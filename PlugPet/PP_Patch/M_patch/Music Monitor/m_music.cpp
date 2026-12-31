#include "plugin_api.h"
#include "media_session.h"
#include "monitor_config.h"
#include "audio_session.h"
#include <algorithm>
#include <string>
#include <vector>

namespace {
const plugin_host_api *host;
bool enabled;
int probability;
std::vector<std::wstring> players;

int configure(const char *json)
{
    char list[1025];
    if (!monitor_config::cfg_string(json, "music_exe", list, sizeof(list)))
        strcpy(list, "MusicBee.exe");
    wchar_t wide[1025];
    if (!MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, list, -1, wide, 1025)) return 1;
    std::vector<std::wstring> next;
    wchar_t *context = nullptr;
    for (auto item = wcstok_s(wide, L",;", &context); item; item = wcstok_s(nullptr, L",;", &context)) {
        item += wcsspn(item, L" \t");
        size_t len = wcslen(item);
        while (len && iswspace(item[len-1])) --len;
        if (len) next.emplace_back(item, len);
    }
    players.swap(next);
    probability = std::clamp(monitor_config::cfg_int(json, "music_prob", 70), 0, 100);
    return 0;
}

bool listed(const wchar_t *app)
{
    for (const auto &player : players)
        if (media::same_app(app, player.c_str())) return true;
    return false;
}

template<class Sessions, class AudioProbe>
bool playback_detected(const Sessions &sessions, AudioProbe audio)
{
    std::vector<std::wstring> inactive;
    if (sessions.any_session(listed, [&](const wchar_t *app, media::Status status, media::Session *) {
        if (status == media::Status::Playing) return true;
        inactive.emplace_back(app);
        return false;
    })) return true;

    // MusicBee may publish no system media session. Respect an explicit pause
    // from a player, but allow other configured players to use their meters.
    return audio([&](const wchar_t *exe) {
        if (!listed(exe)) return false;
        for (const auto &app : inactive)
            if (media::same_app(app.c_str(), exe)) return false;
        return true;
    });
}

bool playing()
{
    // Keep the WinRT/COM apartment alive for both media and audio queries.
    media::PlaybackSessions sessions;
    return playback_detected(sessions, [](auto accept) { return music::audio_playing(accept); });
}

int init(const plugin_host_api *api, const char *json)
{
    if (!api || api->api_version != PLUGIN_API_VERSION || !api->report_probability) return 1;
    host = api;
    return configure(json);
}

int enable() { enabled = true; return 0; }
void disable() { enabled = false; }
void shutdown() { disable(); host = nullptr; players.clear(); }

void analyze(uint64_t)
{
    if (enabled && host && probability > 0 && !players.empty() && playing())
        host->report_probability(host->ctx, "music", probability);
}

const plugin_port_desc outputs[] = {{"music", "听音乐", "指定的音乐播放器正在播放，支持后台和最小化"}};
const plugin_manifest manifest = {
    "听音乐监控", "检测音乐播放器的系统媒体会话或进程音频输出，默认识别 MusicBee。",
    "M", 0, nullptr, 1, outputs
};
const plugin_api api = {
    PLUGIN_API_VERSION, "music", "1.0.0", 0,
    init, shutdown, enable, disable, nullptr, nullptr, analyze, configure, &manifest
};
}

extern "C" __declspec(dllexport) const plugin_api *plugin_get_api()
{
    return &api;
}
