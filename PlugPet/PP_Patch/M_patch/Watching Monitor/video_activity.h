#pragma once

#include <windows.h>
#include <cstdlib>

namespace video {

inline bool matches_screen(POINT top, POINT bottom, RECT screen)
{
    return labs(top.x - screen.left) <= 2 && labs(top.y - screen.top) <= 2 &&
           labs(bottom.x - screen.right) <= 2 && labs(bottom.y - screen.bottom) <= 2;
}

inline HWND visible_window(const RECT &screen)
{
    POINT center{screen.left + (screen.right - screen.left) / 2,
                 screen.top + (screen.bottom - screen.top) / 2};
    return GetAncestor(WindowFromPoint(center), GA_ROOT);
}

inline bool fullscreen_client(HWND window)
{
    RECT rect;
    MONITORINFO info{};
    info.cbSize = sizeof(info);
    if (!window || IsIconic(window) || !IsWindowVisible(window) ||
        !GetClientRect(window, &rect) ||
        !GetMonitorInfoW(MonitorFromWindow(window, MONITOR_DEFAULTTONULL), &info)) {
        return false;
    }
    POINT top{rect.left, rect.top}, bottom{rect.right, rect.bottom};
    return ClientToScreen(window, &top) && ClientToScreen(window, &bottom) &&
           matches_screen(top, bottom, info.rcMonitor) && visible_window(info.rcMonitor) == window;
}

inline bool executable(HWND window, wchar_t *exe, DWORD capacity)
{
    DWORD pid = 0;
    if (!GetWindowThreadProcessId(window, &pid)) return false;
    HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (!process) return false;
    wchar_t path[MAX_PATH];
    DWORD length = MAX_PATH;
    BOOL ok = QueryFullProcessImageNameW(process, 0, path, &length);
    CloseHandle(process);
    if (!ok) return false;
    const wchar_t *base = wcsrchr(path, L'\\');
    return wcscpy_s(exe, capacity, base ? base + 1 : path) == 0;
}

} // namespace video
