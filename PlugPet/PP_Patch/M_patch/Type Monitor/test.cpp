#include "plugin_api.h"
#include <windows.h>
#include <cassert>
#include <cstring>

static uint64_t now = 100;
static int score;
int main()
{
    plugin_host_api host{};
    host.api_version = PLUGIN_API_VERSION;
    host.now_ms = [](void *) { return now; };
    host.get_foreground = [](void *, plugin_foreground *) { assert(false); return 0; };
    host.report_probability = [](void *, const char *mode, int value) {
        assert(!strcmp(mode, "typing") && !score);
        score = value;
        return 1;
    };
    const auto api = plugin_get_api();
    assert(!strcmp(api->name, "type") && api->manifest->output_count == 1);
    assert(!strcmp(api->manifest->outputs[0].id, "typing"));
    assert(!api->init(&host, "{}") && !api->enable());
    auto key = [&](unsigned vk, const char *text, bool ctrl=false) {
        plugin_key_event ev{};
        ev.vk = vk;
        ev.text = text;
        ev.text_len = int(strlen(text));
        ev.ctrl = ctrl;
        api->on_key(&ev);
    };
    auto check = [&](int expected) {
        score = 0;
        api->on_analyze(now);
        assert(score == expected);
    };
    key(VK_F11, "[F11]");
    key(VK_LEFT, "[Left]");
    key('C', "[Ctrl+C]", true);
    key(VK_TAB, "[Tab]");
    check(0);
    key('A', "a");
    key(VK_OEM_4, "[");
    check(0);
    key(VK_SPACE, " ");
    check(91);
    now += 5001;
    check(0);
    assert(!api->reconfigure(R"({"typing_min_keys":2,"typing_window_ms":600,"typing_prob":72})"));
    key(VK_BACK, "[Backspace]");
    key(VK_RETURN, "\n");
    check(74);
    now += 601;
    check(0);
    for (int i=0; i<20; ++i) key('A', "a");
    check(88);
    api->disable();
    check(0);
    api->enable();
    check(0);
    api->shutdown();
}
