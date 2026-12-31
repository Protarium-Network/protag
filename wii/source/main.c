// ProTag Wii
//
// Priiloader starts this each time the console goes back to the Wii Menu. It reads which game was
// running, adds it to the player's tag and goes on to the Wii Menu. That covers everything the Wii
// Menu starts: discs, WiiWare and Virtual Console. USB loaders tell the server themselves.
//
// From the Homebrew Channel it checks the set-up and can add the disc that is in the drive.
//
// SPDX-License-Identifier: AGPL-3.0-only
#include <fat.h>
#include <gccore.h>
#include <malloc.h>
#include <network.h>
#include <ogc/isfs.h>
#include <ogc/lwp.h>
#include <ogc/machine/processor.h>
#include <sdcard/wiisd_io.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>
#include <wiiuse/wpad.h>

#include "protag.h"

#ifndef POLLIN
#define POLLIN 0x0001
#endif

#define FOLDER "sd:/apps/protag"
#define STATE_FILE FOLDER "/state.txt"
#define LOG_FILE FOLDER "/log.txt"
#define AUTO_LOG_FILE FOLDER "/automatic.txt"
// The Wii Menu waits for this, so it may not take long.
#define AUTO_TIMEOUT_MS 20000
#define MANUAL_TIMEOUT_MS 45000
#define SOCKET_TIMEOUT_MS 8000
// The server takes two games a minute.
#define MAX_PER_RUN 2

static const char *const TAG_FILES[] = {
        FOLDER "/Wiinnertag.xml",
        "sd:/riftwii/Wiinnertag.xml",
        "sd:/apps/usbloader_gx/Wiinnertag.xml",
};

static Server sServer;
static State sState;
static char sLog[2048];

static volatile bool sBusy;
static volatile int sSent;
static char sMessage[160];

static void note(const char *text) {
    // Never the key: people share this file when they need help.
    const size_t used = strlen(sLog);
    snprintf(sLog + used, sizeof(sLog) - used, "%s\n", text);
    SYS_Report("ProTag: %s\n", text);
}

static bool read_file(const char *path, char *out, size_t size) {
    FILE *file = fopen(path, "rb");
    if (file == NULL) return false;
    const size_t got = fread(out, 1, size - 1, file);
    fclose(file);
    out[got] = '\0';
    return got > 0;
}

static void write_file(const char *path, const char *text) {
    FILE *file = fopen(path, "wb");
    if (file == NULL) return;
    fwrite(text, 1, strlen(text), file);
    fclose(file);
}

static void save(const char *log) {
    char text[1024];
    if (write_state(&sState, text, sizeof(text)) >= 0) write_file(STATE_FILE, text);
    write_file(log, sLog);
}

static bool load_server(void) {
    static char xml[8192];
    for (size_t i = 0; i < sizeof(TAG_FILES) / sizeof(TAG_FILES[0]); i++) {
        if (read_file(TAG_FILES[i], xml, sizeof(xml)) && parse_wiinnertag(xml, &sServer)) return true;
    }
    return false;
}

// Also says in the log what was there: without a game nothing is shown, and then nobody
// can tell whether the program ran.
static bool read_play_record(Game *game) {
    static uint8_t record[0x80] ATTRIBUTE_ALIGN(32);
    static const char path[] ATTRIBUTE_ALIGN(32) = "/title/00000001/00000002/data/play_rec.dat";
    char text[128];
    snprintf(text, sizeof(text), "Started by Priiloader, IOS %d", (int) IOS_GetVersion());
    note(text);

    s32 got      = -1;
    const s32 fd = ISFS_Initialize() < 0 ? -1 : ISFS_Open(path, ISFS_OPEN_READ);
    if (fd >= 0) {
        got = ISFS_Read(fd, record, sizeof(record));
        ISFS_Close(fd);
    }
    ISFS_Deinitialize();
    if (got != sizeof(record)) {
        snprintf(text, sizeof(text), "No play record (open %d, read %d)", (int) fd, (int) got);
        note(text);
        return false;
    }
    if (parse_play_record(record, sizeof(record), game)) return true;

    char id[7] = {0};
    for (int i = 0; i < 6; i++) {
        const char c = (char) record[0x68 + i];
        id[i]        = c >= ' ' && c < 0x7F ? c : '.';
    }
    const u32 *words = (const u32 *) record;
    u32 sum          = 0;
    for (int i = 1; i < 0x20; i++) sum += words[i];
    const s64 start = *(const s64 *) (record + 0x58);
    const s64 last  = *(const s64 *) (record + 0x60);
    snprintf(text, sizeof(text), "No game in the play record (ID %s, sum %s, played %d s)", id,
             sum == words[0] ? "right" : "wrong", (int) ((last - start) / 60750000));
    note(text);
    return false;
}

static bool wait_for(s32 sock, u32 events) {
    struct pollsd sd = {.socket = sock, .events = events, .revents = 0};
    return net_poll(&sd, 1, SOCKET_TIMEOUT_MS) > 0 && (sd.revents & events) != 0;
}

// Returns the HTTP status, or 0 when the server did not answer.
static int send_game(const Game *game) {
    static char request[2048];
    static char response[2048];
    const char *body = "";
    int status       = 0;

    if (!build_request(&sServer, game, (uint32_t) time(NULL), request, sizeof(request))) return 0;
    struct hostent *host = net_gethostbyname(sServer.host);
    if (host == NULL || host->h_addr_list[0] == NULL) {
        snprintf(sMessage, sizeof(sMessage), "%s was not found", sServer.host);
        return 0;
    }
    const s32 sock = net_socket(AF_INET, SOCK_STREAM, IPPROTO_IP);
    if (sock < 0) return 0;

    struct sockaddr_in address;
    memset(&address, 0, sizeof(address));
    address.sin_family = AF_INET;
    address.sin_port   = htons(sServer.port);
    memcpy(&address.sin_addr, host->h_addr_list[0], sizeof(address.sin_addr));

    const s32 length = (s32) strlen(request);
    if (net_connect(sock, (struct sockaddr *) &address, sizeof(address)) >= 0 &&
        net_send(sock, request, length, 0) == length) {
        size_t used = 0;
        while (used + 1 < sizeof(response) && wait_for(sock, POLLIN)) {
            const s32 got = net_recv(sock, response + used, sizeof(response) - 1 - used, 0);
            if (got <= 0) break;
            used += got;
        }
        response[used] = '\0';
        status         = parse_response(response, &body);
    }
    net_close(sock);

    if (status == 200) {
        snprintf(sMessage, sizeof(sMessage), "%s is on your tag", game->id);
    } else if (status == 401) {
        snprintf(sMessage, sizeof(sMessage), "Your key is not right. Download Wiinnertag.xml again");
    } else if (status == 0) {
        snprintf(sMessage, sizeof(sMessage), "%s did not answer", sServer.host);
    } else {
        snprintf(sMessage, sizeof(sMessage), "%s was not added (HTTP %d)", game->id, status);
    }
    return status;
}

static void *send_queue(void *unused) {
    (void) unused;
    s32 online = -1;
    for (int i = 0; i < 5 && online < 0; i++) {
        online = net_init();
        if (online < 0) usleep(300000);
    }
    if (online < 0) {
        snprintf(sMessage, sizeof(sMessage), "No internet connection (%ld)", (long) online);
        note(sMessage);
    }
    for (int i = 0; online >= 0 && i < MAX_PER_RUN && sState.count > 0; i++) {
        const Game game  = sState.queue[0];
        const int status = send_game(&game);
        note(sMessage);
        // A game the server does not want will not get better. Everything else is tried again.
        if (status != 200 && status != 400) break;
        remove_first(&sState);
        if (status == 200) {
            sState.sent = game;
            sSent++;
        }
    }
    sBusy = false;
    return NULL;
}

// On its own thread: a network that hangs may not keep the player from the Wii Menu.
static bool send_with_timeout(int timeout_ms) {
    lwp_t thread;
    sSent       = 0;
    sMessage[0] = '\0';
    sBusy       = true;
    if (LWP_CreateThread(&thread, send_queue, NULL, NULL, 64 * 1024, 60) < 0) return false;
    for (int waited = 0; sBusy && waited < timeout_ms; waited += 50) usleep(50000);
    if (sBusy) {
        snprintf(sMessage, sizeof(sMessage), "The connection took too long");
        note(sMessage);
        return false; // the thread is still using the queue
    }
    LWP_JoinThread(thread, NULL);
    return true;
}

static void start_video(void) {
    VIDEO_Init();
    GXRModeObj *mode = VIDEO_GetPreferredMode(NULL);
    void *buffer     = MEM_K0_TO_K1(SYS_AllocateFramebuffer(mode));
    console_init(buffer, 20, 20, mode->fbWidth - 20, mode->xfbHeight - 20, mode->fbWidth * VI_DISPLAY_PIX_SZ);
    VIDEO_Configure(mode);
    VIDEO_SetNextFramebuffer(buffer);
    VIDEO_SetBlack(FALSE);
    VIDEO_Flush();
    VIDEO_WaitVSync();
    if (mode->viTVMode & VI_NON_INTERLACE) VIDEO_WaitVSync();
}

static void go_to_wii_menu(void) {
    // "Pune" tells Priiloader to start the Wii Menu, and not this program again.
    *(vu32 *) 0x8132FFFB = 0x50756E65;
    DCFlushRange((void *) 0x8132FFE0, 64);
    *(vu32 *) 0x817FEFF0 = 0x50756E65;
    DCFlushRange((void *) 0x817FEFE0, 64);
    SYS_ResetSystem(SYS_RETURNTOMENU, 0, 0);
}

static void run_automatic(void) {
    // Also when nothing is shown: libogc turns the picture black before it starts the Wii Menu, and
    // without this that reads from address 0. The console then stays on a black screen.
    VIDEO_Init();

    Game game;
    const bool played = read_play_record(&game);

    bool card = false;
    for (int i = 0; i < 10 && !card; i++) {
        card = fatMountSimple("sd", &__io_wiisd);
        if (!card) usleep(200000);
    }
    if (!card) {
        start_video();
        printf("\n\n  ProTag: the SD card cannot be read.\n");
        sleep(3);
        go_to_wii_menu();
    }

    static char text[1024];
    if (!read_file(STATE_FILE, text, sizeof(text))) text[0] = '\0';
    parse_state(text, &sState);
    if (played && queue_game(&sState, &game)) {
        snprintf(text, sizeof(text), "Played: %s", game.id);
        note(text);
        // First on the card, so the game is not lost when the console is turned off now.
        save(AUTO_LOG_FILE);
        if (!load_server()) {
            note("No Wiinnertag.xml with an http address and a key");
        } else {
            start_video();
            printf("\n\n  ProTag: adding %s to your tag...\n", game.id);
            if (!send_with_timeout(AUTO_TIMEOUT_MS)) {
                // The queue is still in use, and it was saved above
                write_file(AUTO_LOG_FILE, sLog);
                fatUnmount("sd");
                go_to_wii_menu();
            }
        }
    } else if (played) {
        note("This game was sent before");
    }
    save(AUTO_LOG_FILE);
    fatUnmount("sd");
    go_to_wii_menu();
}

// Talks to the drive like a game does, https://wiibrew.org/wiki//dev/di. libdi only works
// with extra rights.
static int drive_command(int fd, u32 command, u32 value, u32 *out) {
    static u32 in[8] ATTRIBUTE_ALIGN(32);
    memset(in, 0, sizeof(in));
    if (out != NULL) memset(out, 0, 32);
    in[0] = command << 24;
    in[1] = value;
    return IOS_Ioctl(fd, command, in, sizeof(in), out, out != NULL ? 32 : 0);
}

// Returns NULL when it worked, otherwise what went wrong.
static const char *read_disc(Game *game) {
    static char path[] ATTRIBUTE_ALIGN(32) = "/dev/di";
    static u32 out[8] ATTRIBUTE_ALIGN(32);
    static char error[96];

    const int fd = IOS_Open(path, 0);
    if (fd < 0) {
        snprintf(error, sizeof(error), "The disc drive cannot be opened (%d)", fd);
        return error;
    }

    const int cover   = drive_command(fd, 0x88, 0, out);
    const u32 status  = out[0];
    const int restart = drive_command(fd, 0x8A, 1, NULL);
    int read          = 0;
    // The drive needs a few seconds to start
    for (int i = 0; i < 20; i++) {
        read = drive_command(fd, 0x70, 0, out);
        if (read == 1) break;
        usleep(500000);
    }
    IOS_Close(fd);

    memset(game, 0, sizeof(*game));
    memcpy(game->id, out, 6);
    game->start = (uint32_t) time(NULL);
    bool valid  = read == 1;
    for (int i = 0; i < 6; i++) {
        const char c = game->id[i];
        if (!((c >= 'A' && c <= 'Z') || (c >= '0' && c <= '9'))) valid = false;
    }
    if (valid) return NULL;
    snprintf(error, sizeof(error), "No Wii or GameCube disc could be read (cover %d/%x, reset %d, read %d)",
             cover, (unsigned) status, restart, read);
    return error;
}

static void run_manual(void) {
    start_video();
    PAD_Init();
    WPAD_Init();
    printf("\n\n  ProTag Wii 1.4\n\n");

    static char text[1024];
    const bool card = fatMountSimple("sd", &__io_wiisd);
    if (card && read_file(STATE_FILE, text, sizeof(text))) parse_state(text, &sState);
    const bool ready = card && load_server();
    if (!card) {
        printf("  The SD card cannot be read.\n");
    } else if (!ready) {
        printf("  Wiinnertag.xml is missing. Sign in on the Protag website, open your\n"
               "  account page and put the Wii files on your SD card.\n");
    } else {
        printf("  Server: %s\n", sServer.host);
        if (sState.sent.id[0]) printf("  Last game added: %s\n", sState.sent.id);
        if (sState.count > 0) printf("  Games waiting: %d\n", sState.count);
        if (read_file(AUTO_LOG_FILE, text, sizeof(text))) {
            printf("\n  Last automatic start:\n%s", text);
        } else {
            printf("\n  Priiloader has not started it yet.\n");
        }
        printf("\n  To add games by themselves, install this program in Priiloader:\n"
               "  Load/Install File > ProTag Wii (press A), then Settings:\n"
               "  Return to: Installed File. Leave Autoboot on System Menu.\n");
        printf("\n  A: add the disc in the drive");
        if (sState.count > 0) printf("    B: send the waiting games");
    }
    printf("\n  HOME or Start: exit\n\n");

    while (SYS_MainLoop()) {
        WPAD_ScanPads();
        PAD_ScanPads();
        const u32 wii  = WPAD_ButtonsDown(0);
        const u32 cube = PAD_ButtonsDown(0);
        if ((wii & (WPAD_BUTTON_HOME | WPAD_CLASSIC_BUTTON_HOME)) || (cube & PAD_BUTTON_START)) break;

        const bool add  = (wii & (WPAD_BUTTON_A | WPAD_CLASSIC_BUTTON_A)) || (cube & PAD_BUTTON_A);
        const bool rest = (wii & (WPAD_BUTTON_B | WPAD_CLASSIC_BUTTON_B)) || (cube & PAD_BUTTON_B);
        if (ready && (add || (rest && sState.count > 0))) {
            Game game;
            const char *error = NULL;
            if (add) {
                printf("  Reading the disc...\n");
                error = read_disc(&game);
            }
            if (error != NULL) {
                note(error);
                save(LOG_FILE);
                printf("  %s.\n", error);
            } else {
                if (add) queue_game(&sState, &game);
                printf("  Sending %s...\n", add ? game.id : "the waiting games");
                if (!send_with_timeout(MANUAL_TIMEOUT_MS)) {
                    printf("  %s. Start ProTag again to retry.\n", sMessage);
                    break;
                }
                save(LOG_FILE);
                printf("  %s.\n", sMessage);
            }
        }
        VIDEO_WaitVSync();
    }
    if (card) fatUnmount("sd");
    WPAD_Shutdown();
}

int main(int argc, char **argv) {
    // Priiloader keeps its installed file in the NAND, /title/00000001/00000002/data/main.bin,
    // and doesn't always say so. The Homebrew Channel always gives the path on the SD card.
    const bool automatic = argc < 1 || argv[0] == NULL || argv[0][0] == '\0' || strncmp(argv[0], "/title/", 7) == 0;
    if (automatic) {
        run_automatic();
    } else {
        run_manual();
    }
    return 0;
}
