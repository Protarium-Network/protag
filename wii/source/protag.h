// ProTag Wii - the parts that do not need a Wii, so they can be tested on a computer.
// SPDX-License-Identifier: AGPL-3.0-only
#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define MAX_HOST 128
#define MAX_PATH_LEN 512
#define MAX_KEY 201
#define MAX_GAMES 20

typedef struct {
    char host[MAX_HOST];
    uint16_t port;
    char path[MAX_PATH_LEN]; // with {ID6} and {KEY} in it
    char key[MAX_KEY];
} Server;

typedef struct {
    char id[7];
    uint32_t start; // seconds since 1970, on the clock of the Wii
} Game;

typedef struct {
    Game sent; // the last game that was added
    Game queue[MAX_GAMES];
    int count;
} State;

// The first <Tag URL="http://..." Key="..."/> of a Wiinnertag.xml.
bool parse_wiinnertag(const char *xml, Server *server);

// What the Wii Menu writes down about the running game (play_rec.dat, 0x80 bytes).
// Returns false when there is no game in it: no record, homebrew or a system channel.
bool parse_play_record(const uint8_t *record, size_t size, Game *game);

void parse_state(const char *text, State *state);
int write_state(const State *state, char *out, size_t size);
// Adds a game that is not known yet. The oldest one makes room when the queue is full.
bool queue_game(State *state, const Game *game);
void remove_first(State *state);

// The whole HTTP request, or false when it does not fit.
bool build_request(const Server *server, const Game *game, uint32_t now, char *out, size_t size);
// 0 when it is not an HTTP answer. `body` is the text after the headers.
int parse_response(const char *response, const char **body);
