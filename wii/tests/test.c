#include <stdio.h>
#include <string.h>

#include "protag.h"

static int failures, checks;
#define CHECK(x) do { checks++; if (!(x)) { failures++; printf("FAIL line %d: %s\n", __LINE__, #x); } } while (0)

static void put(uint8_t *p, uint64_t value, int bytes) {
    for (int i = 0; i < bytes; i++) p[i] = (uint8_t) (value >> (8 * (bytes - 1 - i)));
}

static void make_record(uint8_t *r, const char *id, uint64_t start, uint64_t last) {
    memset(r, 0, 0x80);
    r[5] = 'M';
    put(r + 0x58, start, 8);
    put(r + 0x60, last, 8);
    memcpy(r + 0x68, id, strlen(id));
    uint32_t sum = 0;
    for (int i = 4; i < 0x80; i += 4) sum += (uint32_t) r[i] << 24 | r[i + 1] << 16 | r[i + 2] << 8 | r[i + 3];
    put(r, sum, 4);
}

int main(void) {
    const uint64_t tick = 60750000ULL, start = 800000000ULL * tick;
    uint8_t r[0x80];
    Game g;
    make_record(r, "RMCP01", start, start + 60 * tick);
    CHECK(parse_play_record(r, sizeof(r), &g) && !strcmp(g.id, "RMCP01") && g.start == 1746684800u);
    CHECK(!parse_play_record(r, 0x7F, &g));
    r[0]++; CHECK(!parse_play_record(r, sizeof(r), &g)); // what the Homebrew Channel does
    make_record(r, "WRUE", start, start + 1); CHECK(parse_play_record(r, sizeof(r), &g) && !strcmp(g.id, "WRUE"));
    make_record(r, "WRUE\1\2", start, start + 1); CHECK(parse_play_record(r, sizeof(r), &g) && !strcmp(g.id, "WRUE"));
    make_record(r, "RMCP01", start, start); CHECK(parse_play_record(r, sizeof(r), &g)); // under a minute
    make_record(r, "SB4P01", start, start); CHECK(parse_play_record(r, sizeof(r), &g));
    make_record(r, "RMCP01", start, start - 1); CHECK(!parse_play_record(r, sizeof(r), &g));
    make_record(r, "UNEO", start, start); CHECK(!parse_play_record(r, sizeof(r), &g)); // forwarder
    // The game that a loader started moves the time of the loader's channel
    make_record(r, "UNEO", start, start + 3600 * tick); CHECK(!parse_play_record(r, sizeof(r), &g));
    make_record(r, "DWFA", start, start + 3600 * tick); CHECK(!parse_play_record(r, sizeof(r), &g));
    for (const char *c = "CEFJLMNPQRSWX"; *c; c++) {
        char id[] = "?ABP"; id[0] = *c;
        make_record(r, id, start, start + 3600 * tick); CHECK(parse_play_record(r, sizeof(r), &g) && !strcmp(g.id, id));
    }
    make_record(r, "DABP01", start, start + 60 * tick); CHECK(parse_play_record(r, sizeof(r), &g)); // a demo disc
    make_record(r, "HAAA", start, start + 1); CHECK(!parse_play_record(r, sizeof(r), &g));
    make_record(r, "HAFP01", start, start + 1); CHECK(!parse_play_record(r, sizeof(r), &g));
    make_record(r, "", start, start + 1); CHECK(!parse_play_record(r, sizeof(r), &g));
    make_record(r, "RM&P01", start, start + 1); CHECK(!parse_play_record(r, sizeof(r), &g));
    memset(r, 0, sizeof(r)); CHECK(!parse_play_record(r, sizeof(r), &g));

    Server s;
    CHECK(parse_wiinnertag("<?xml version=\"1.0\"?><Tag URL=\"http://tag.example/wii?game={ID6}&amp;key={KEY}\" Key=\"a b&amp;c\"/>", &s));
    CHECK(!strcmp(s.host, "tag.example") && s.port == 80 && !strcmp(s.path, "/wii?game={ID6}&key={KEY}") && !strcmp(s.key, "a b&c"));
    CHECK(parse_wiinnertag("<Tag URL=\"https://riitag.example/wii?game={ID6}&amp;key={KEY}\" Key=\"x\"/>\n<Tag Key='y' URL='http://h:3000/wii?key={KEY}&game={ID6}' />", &s));
    CHECK(!strcmp(s.host, "h") && s.port == 3000 && !strcmp(s.key, "y"));
    CHECK(!parse_wiinnertag("", &s) && !parse_wiinnertag("<Tag URL=\"http://h/wii\" Key=\"x\"/>", &s) && !parse_wiinnertag("<Tag URL=\"http://h/{ID6}{KEY}\" Key=\"\"/>", &s) && !parse_wiinnertag("<Tag URL=\"http://h", &s));
    CHECK(!parse_wiinnertag("<Tag URL=\"http://h:99999/{ID6}{KEY}\" Key=\"x\"/>", &s));

    char out[2048]; const char *body;
    parse_wiinnertag("<Tag URL=\"http://h:3000/wii?game={ID6}&amp;key={KEY}\" Key=\"a b\"/>", &s);
    strcpy(g.id, "RMCP01"); g.start = 1000;
    CHECK(build_request(&s, &g, 1600, out, sizeof(out)) && strstr(out, "GET /wii?game=RMCP01&key=a%20b&started=600 HTTP/1.1\r\nHost: h:3000\r\n") == out);
    CHECK(build_request(&s, &g, 10, out, sizeof(out)) && strstr(out, "&started=0 ") && !build_request(&s, &g, 1600, out, 40));
    char key[201]; memset(key, '%', 200); key[200] = 0; strcpy(s.key, key);
    CHECK(build_request(&s, &g, 1600, out, sizeof(out)) && strlen(out) > 600);
    CHECK(parse_response("HTTP/1.1 200 OK\r\nA: b\r\n\r\nhi", &body) == 200 && !strcmp(body, "hi"));
    CHECK(parse_response("", &body) == 0 && parse_response("nonsense", &body) == 0 && parse_response("HTTP/1.0 401 No", &body) == 401);

    State st, copy;
    parse_state("sent RMCP01 5\nqueue WRUE 7\nrubbish\nqueue bad!id 3\nqueue SB4P01 9", &st);
    CHECK(!strcmp(st.sent.id, "RMCP01") && st.count == 2 && st.queue[1].start == 9);
    CHECK(write_state(&st, out, sizeof(out)) > 0); parse_state(out, &copy); CHECK(!memcmp(&st, &copy, sizeof(st)));
    CHECK(write_state(&st, out, 10) == -1);
    Game again = st.sent; CHECK(!queue_game(&st, &again) && !queue_game(&st, &st.queue[0]));
    for (int i = 0; i < 30; i++) { Game n = {"RSBP01", 100 + i}; CHECK(queue_game(&st, &n)); }
    CHECK(st.count == MAX_GAMES && st.queue[MAX_GAMES - 1].start == 129 && st.queue[0].start == 110);
    remove_first(&st); CHECK(st.count == MAX_GAMES - 1 && st.queue[0].start == 111);
    printf("%d checks, %d failures\n", checks, failures);
    return failures != 0;
}
