#include "plugin_api.h"
#include "response_config.h"

static const plugin_host_api *host;
static response_config config;
static bool active, entered, finished;
static uint64_t entered_at;

static void tick(uint64_t now)
{
    if (!active || !host->is_connected(host->ctx)) return;
    if (!entered) {
        if (!host->send_line(host->ctx, config.command[0])) return;
        entered = true;
        entered_at = now;
    }
    if (!finished && config.command[1][0] && now >= entered_at &&
        now - entered_at >= (uint64_t)config.delay_ms) {
        finished = host->send_line(host->ctx, config.command[1]) != 0;
    }
}

static int enable(void)
{
    active = true;
    entered = finished = false;
    tick(host->now_ms(host->ctx));
    return 0;
}

static void disable(void)
{
    if (active && entered && config.command[2][0] &&
        !host->send_line(host->ctx, config.command[2])) {
        host->log(host->ctx, 1, "response: exit command could not be queued");
    }
    active = false;
}

static int configure(const char *json)
{
    response_config next;
    if (!response_parse(json, &next)) return 1;
    bool restart = active;
    if (restart) disable();
    config = next;
    return restart ? enable() : 0;
}

static int init(const plugin_host_api *api, const char *json)
{
    if (!api || api->api_version != PLUGIN_API_VERSION) return 1;
    host = api;
    return configure(json);
}

static const plugin_port_desc inputs[] = {
    {"*", "通用", "接受已发现的所有监控模式"}
};
static const plugin_manifest manifest = {
    "通用响应", "激活、延时和退出时发送串口指令，可切换动画或界面。", "R",
    1, inputs, 0, NULL
};
static const plugin_api api = {
    PLUGIN_API_VERSION, "response", "1.1.0", 50,
    init, disable, enable, disable, NULL, tick, NULL, configure, &manifest
};

__declspec(dllexport) const plugin_api *plugin_get_api(void)
{
    return &api;
}
