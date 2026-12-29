# Type Monitor（M 型插件，MinGW g++，x64）
CC      := g++
TARGET  := m_type.dll
SRC     := m_type.cpp
INCS    := -I..\..\include
CFLAGS  := -O2 -Wall -Wextra -shared -static-libgcc -static-libstdc++

all: $(TARGET)

$(TARGET): $(SRC) ..\..\include\plugin_api.h config.rc type_config.json
	windres config.rc -O coff -o config.res
	$(CC) $(CFLAGS) $(INCS) $(SRC) config.res -o $(TARGET)
	@del /Q config.res

test: $(TARGET) test.cpp
	$(CC) -Wall -Wextra $(INCS) test.cpp $(TARGET) -o test.exe
	.\test.exe

clean:
	@if exist test.exe del /Q test.exe
	@if exist $(TARGET) del /Q $(TARGET)

.PHONY: all clean test
