// SPDX-License-Identifier: AGPL-3.0-only
#include "protag.h"

#include <ctype.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define RECORD_SIZE 0x80
#define TICKS_PER_SECOND 60750000ULL
#define SECONDS_TO_2000 946684800ULL

static bool read_attribute(const char *tag, const char *end, const char *name, char *out, size_t size) {
    const size_t length = strlen(name);
    for (const char *p = tag; p + length + 2 < end; p++) {
        if (!isspace((unsigned char) p[0]) || strncmp(p + 1, name, length) != 0) {
            continue;
        }
        p += 1 + length;
        while (p < end && isspace((unsigned char) *p)) p++;
        if (p >= end || *p++ != '=') return false;
        while (p < end && isspace((unsigned char) *p)) p++;
        const char quote = p < end ? *p++ : 0;
        if (quote != '"' && quote != '\'') return false;

        size_t used = 0;
        while (p < end && *p != quote) {
            if (used + 1 >= size) return false;
            if (strncmp(p, "&amp;", 5) == 0) {
                out[used++] = '&';
                p += 5;
            } else {
                out[used++] = *p++;
            }
        }
        out[used] = '\0';
        return p < end && used > 0;
    }
    return false;
}

static bool parse_url(const char *url, Server *server) {
    // There is no HTTPS here. The website writes http:// in the file.
    if (strncmp(url, "http://", 7) != 0) return false;
    url += 7;
    const size_t length = strcspn(url, ":/");
    if (length == 0 || length >= sizeof(server->host)) return false;
    memcpy(server->host, url, length);
    server->host[length] = '\0';
    url += length;

    server->port = 80;
    if (*url == ':') {
        char *end;
        const unsigned long port = strtoul(url + 1, &end, 10);
        if (port == 0 || port > 65535) return false;
        server->port = (uint16_t) port;
        url = end;
    }
    if (*url != '/' || strlen(url) >= sizeof(server->path)) return false;
    for (const char *p = url; *p; p++) {
        if ((unsigned char) *p <= ' ' || (unsigned char) *p >= 0x7F) return false;
    }
    strcpy(server->path, url);
    return strstr(url, "{ID6}") != NULL && strstr(url, "{KEY}") != NULL;
}

bool parse_wiinnertag(const char *xml, Server *server) {
    for (const char *tag = strstr(xml, "<Tag"); tag != NULL; tag = strstr(tag + 4, "<Tag")) {
        // The URL has no '>' in it.
        const char *end = strchr(tag, '>');
        if (end == NULL) return false;
        char url[MAX_HOST + MAX_PATH_LEN];
        memset(server, 0, sizeof(*server));
        if (read_attribute(tag, end, "URL", url, sizeof(url)) &&
            read_attribute(tag, end, "Key", server->key, sizeof(server->key)) && parse_url(url, server)) {
            return true;
        }
    }
    return false;
}

static uint32_t read32(const uint8_t *p) {
    return (uint32_t) p[0] << 24 | (uint32_t) p[1] << 16 | (uint32_t) p[2] << 8 | p[3];
}

static uint64_t read64(const uint8_t *p) {
    return (uint64_t) read32(p) << 32 | read32(p + 4);
}

static bool valid_id(const char *id) {
    const size_t length = strlen(id);
    if (length != 4 && length != 6) return false;
    for (size_t i = 0; i < length; i++) {
        if (!isupper((unsigned char) id[i]) && !isdigit((unsigned char) id[i])) return false;
    }
    return true;
}

// The first letter of what Nintendo released: discs, WiiWare, Virtual Console and channels. A USB
// loader's own channel has another one, such as UNEO of USB Loader GX. A game that is started from
// there keeps the ID of that channel in the play record. The loader reports the game itself.
static bool is_released(const char *id) {
    return strlen(id) != 4 || strchr("CEFHJLMNPQRSWX", id[0]) != NULL;
}

bool parse_play_record(const uint8_t *record, size_t size, Game *game) {
    if (size < RECORD_SIZE) return false;
    uint32_t sum = 0;
    for (size_t i = 4; i < RECORD_SIZE; i += 4) sum += read32(record + i);
    // The Homebrew Channel breaks the checksum on purpose, so homebrew is not a game.
    if (sum == 0 || sum != read32(record)) return false;

    const uint64_t start = read64(record + 0x58);
    const uint64_t last  = read64(record + 0x60);
    // Games move "last" for the first time after a minute. A channel that only starts
    // homebrew never does. Discs start with R or S, and those always count.
    const bool disc = record[0x68] == 'R' || record[0x68] == 'S';
    if (start == 0 || last < start || (last == start && !disc)) return false;

    memset(game, 0, sizeof(*game));
    memcpy(game->id, record + 0x68, 6);
    if (!valid_id(game->id)) {
        game->id[4] = '\0';
        if (!valid_id(game->id)) return false;
    }
    // HA..: Mii Channel, Shop, Photo Channel and so on.
    if (strncmp(game->id, "HA", 2) == 0 || !is_released(game->id)) return false;

    game->start = (uint32_t) (start / TICKS_PER_SECOND + SECONDS_TO_2000);
    return true;
}

static bool same_game(const Game *a, const Game *b) {
    return a->start == b->start && strcmp(a->id, b->id) == 0;
}

void parse_state(const char *text, State *state) {
    memset(state, 0, sizeof(*state));
    while (*text) {
        char kind[7];
        Game game = {0};
        unsigned long start;
        if (sscanf(text, "%6s %6s %lu", kind, game.id, &start) == 3 && valid_id(game.id)) {
            game.start = (uint32_t) start;
            if (strcmp(kind, "sent") == 0) {
                state->sent = game;
            } else if (strcmp(kind, "queue") == 0 && state->count < MAX_GAMES) {
                state->queue[state->count++] = game;
            }
        }
        text += strcspn(text, "\n");
        if (*text) text++;
    }
}

int write_state(const State *state, char *out, size_t size) {
    size_t used = 0;
    out[0]      = '\0';
    if (state->sent.id[0]) {
        used += snprintf(out, size, "sent %s %lu\n", state->sent.id, (unsigned long) state->sent.start);
    }
    for (int i = 0; i < state->count && used < size; i++) {
        used += snprintf(out + used, size - used, "queue %s %lu\n", state->queue[i].id,
                         (unsigned long) state->queue[i].start);
    }
    return used < size ? (int) used : -1;
}

void remove_first(State *state) {
    if (state->count == 0) return;
    state->count--;
    memmove(&state->queue[0], &state->queue[1], sizeof(Game) * state->count);
}

bool queue_game(State *state, const Game *game) {
    if (same_game(&state->sent, game)) return false;
    for (int i = 0; i < state->count; i++) {
        if (same_game(&state->queue[i], game)) return false;
    }
    if (state->count == MAX_GAMES) remove_first(state);
    state->queue[state->count++] = *game;
    return true;
}

bool build_request(const Server *server, const Game *game, uint32_t now, char *out, size_t size) {
    static const char HEX[] = "0123456789ABCDEF";
    char path[MAX_PATH_LEN + 3 * MAX_KEY + 64];
    size_t used = 0;
    for (const char *p = server->path; *p;) {
        if (used + 3 * MAX_KEY + 40 >= sizeof(path)) return false;
        if (strncmp(p, "{ID6}", 5) == 0) {
            used += sprintf(path + used, "%s", game->id);
            p += 5;
        } else if (strncmp(p, "{KEY}", 5) == 0) {
            for (const char *k = server->key; *k; k++) {
                const unsigned char c = (unsigned char) *k;
                if (isalnum(c) || strchr("-._~", c) != NULL) {
                    path[used++] = (char) c;
                } else {
                    path[used++] = '%';
                    path[used++] = HEX[c >> 4];
                    path[used++] = HEX[c & 15];
                }
            }
            p += 5;
        } else {
            path[used++] = *p++;
        }
    }
    path[used] = '\0';

    // How long ago the game started, so the server can leave out one a loader already sent.
    const uint32_t ago = now > game->start ? now - game->start : 0;
    char host[MAX_HOST + 8];
    if (server->port == 80) {
        snprintf(host, sizeof(host), "%s", server->host);
    } else {
        snprintf(host, sizeof(host), "%s:%u", server->host, server->port);
    }
    const int length = snprintf(out, size,
                                "GET %s%cstarted=%lu HTTP/1.1\r\nHost: %s\r\nUser-Agent: ProTagWii/1.4\r\n"
                                "Connection: close\r\n\r\n",
                                path, strchr(path, '?') ? '&' : '?', (unsigned long) ago, host);
    return length > 0 && (size_t) length < size;
}

int parse_response(const char *response, const char **body) {
    int status = 0;
    *body      = "";
    if (sscanf(response, "HTTP/%*d.%*d %3d", &status) != 1) return 0;
    const char *end = strstr(response, "\r\n\r\n");
    if (end != NULL) *body = end + 4;
    return status;
}
