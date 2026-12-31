# Watching Monitor（M 型插件，MinGW g++，x64）
CC      := g++
TARGET  := m_watching.dll
SRC     := m_watching.cpp
INCS    := -I..\..\include
CFLAGS  := -O2 -Wall -Wextra -static

all: $(TARGET)

$(TARGET): $(SRC) video_activity.h ..\..\include\media_session.h ..\..\include\monitor_config.h ..\..\include\plugin_api.h config.rc watching_config.json
	windres config.rc -O coff -o config.res
	$(CC) $(CFLAGS) $(INCS) -shared -s $(SRC) config.res -o $(TARGET) -lruntimeobject -lole32
	@del /Q config.res

test: test.cpp $(SRC) video_activity.h ..\..\include\media_session.h ..\..\include\monitor_config.h ..\..\include\plugin_api.h
	$(CC) $(CFLAGS) $(INCS) test.cpp -o watching_test.exe -lruntimeobject -lole32
	.\watching_test.exe

clean:
	@if exist watching_test.exe del /Q watching_test.exe
	@if exist $(TARGET) del /Q $(TARGET)

.PHONY: all clean test
