// Finds out which game a Discord activity is about.
// Ported from https://github.com/t0g3pii/RiiTag-Emulator-Bot (ISC).

const NXAPI_SWITCH_2 = "1358060657957928970"; // name: "Nintendo Switch 2", game in details
const AZAHAR = "1345366770436800533"; // name: "Azahar Emulator", game in state
const SWITCH_RPC = "1249119754522857616"; // github.com/llsc12/SwitchRPC, name: game
const REEF_RPC = "1548974295991197706"; // name: game
// Not games: these only mention the Nintendo Switch in their texts
const IGNORED_APPLICATIONS = new Set(["463151177836658699", "463097721130188830"]);

const CONSOLE_NAMES = new Set(["Nintendo Switch", "Nintendo Switch 2", "Switch", "Switch 2"]);

const CLASSICS = /\W*\s[-\u2013\u2014]\s*Nintendo (?:Classics|Switch Online)\b/;

const clean = text => (text || "").replace(/\s+/g, " ").trim();

// The Switch database has the older names of these apps, except for the newest ones
function classicsApp(text) {
    if (/^(Virtual Boy|Nintendo GameCube)/.test(text)) return text;
    return text.replace(CLASSICS, " - Nintendo Switch Online").replace(/^SEGA Genesis/i, "SEGA Mega Drive");
}

function found(platform, path, game, params) {
    return { platform, path, game, params };
}

function switchGame(platform, name, aliases) {
    const game = clean(name);
    if (!game) return null;
    return found(platform, "switch", game, { gameName: aliases[game] || game });
}

/**
 * Returns { platform, path, game, params } or null if no game is running.
 */
export function detectGame(activity, options = {}) {
    const aliases = options.aliases || {};
    const name = activity.name || "";
    const details = activity.details || "";
    const state = activity.state || "";
    const largeText = activity.assets?.largeText || "";
    const appId = activity.applicationId?.toString();

    if (IGNORED_APPLICATIONS.has(appId)) return null;

    if (name === "Dolphin Emulator") {
        const match = /\(([^()]*)\)[^()]*$/.exec(details);
        const id = match && match[1].split(",")[0].trim();
        // Longer IDs are Wii titles which aren't available on RiiTag
        if (!id || id.length > 6) return null;
        return found("Dolphin", "wii", clean(details), { game: id });
    }

    if (name === "citra" || name === "Nintendo 3DS" || name.includes("(3DS)")) {
        let game = name.replace(" (3DS)", "");
        if (name === "citra") game = state;
        if (name === "Nintendo 3DS") game = details;
        game = clean(game);
        return game ? found("3DS", "3ds", game, { gameName: game }) : null;
    }

    // "Playing: <game>", before 2026 only the game
    if (appId === AZAHAR) {
        const game = clean(state.replace(/^Playing: /, ""));
        return game ? found("Azahar", "3ds", game, { gameName: game }) : null;
    }

    // 3ds-presence.top: the activity is named after the game, its icon has the title ID.
    // 00040000 is a game, the Home Menu and system apps have another one.
    if (/3ds-presence\.top\/imgs\/00040000[0-9a-f]{8}\//i.test(activity.assets?.largeImage || "")) {
        const game = clean(name);
        return game ? found("3DS", "3ds", game, { gameName: game }) : null;
    }

    if (name === "Cemu") {
        const game = state.replace("Playing", "").trim();
        if (!game || game === "Idling") return null;
        return found("Cemu", "wiiu", clean(game), { origin: "Cemu", gameTID: game });
    }

    // Ryujinx and its forks: "Playing <game>", the other line is the play time
    if (/^(Ryujinx|Kenji-NX)/.test(name)) {
        const match = /^Playing (.+)/s.exec(details) || /^Playing (.+)/s.exec(state);
        return match ? switchGame(name, match[1], aliases) : null;
    }

    // yuzu and its forks (Eden, Citron, Suyu, ...): game in state
    if (name === "Yuzu" || name === "yuzu" || /emulator for the nintendo switch/i.test(largeText)) {
        if (/not in game|in the menus/i.test(details) || /not in game/i.test(state)) return null;
        // Placeholder of the emulators for unknown titles
        if (/^Nintendo Switch game\b/i.test(state)) return null;
        return switchGame(name, state, aliases);
    }

    if (CONSOLE_NAMES.has(name) || appId === NXAPI_SWITCH_2) {
        return switchGame("Switch", details.replace(/^Playing /, ""), aliases);
    }

    // Reef shows this when the player is online without a game
    if (name === "Online" && / \| RPC by Reef$/.test(activity.assets?.smallText || "")) return null;

    // The activity is named after the game
    if (
        appId === REEF_RPC ||
        appId === SWITCH_RPC ||
        / \| RPC by Reef$/.test(largeText) ||
        /\bnxapi\b/i.test(largeText) ||
        options.switchApplicationIds?.has(appId)
    ) {
        // An old game in "Nintendo 64 - Nintendo Classics": the Switch database only has that app
        const classics = [details, name].map(clean).find(text => CLASSICS.test(text));
        if (classics) return switchGame("Switch", classicsApp(classics), aliases);
        return switchGame("Switch", name, aliases);
    }

    return null;
}

