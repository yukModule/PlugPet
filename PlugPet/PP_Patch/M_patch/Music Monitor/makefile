CXX := g++
TARGET := m_music.dll
HEADERS := audio_session.h ..\..\include\media_session.h ..\..\include\monitor_config.h ..\..\include\plugin_api.h
CXXFLAGS := -std=c++17 -O2 -Wall -Wextra -static -I..\..\include
LIBS := -lruntimeobject -lole32 -luuid

all: $(TARGET)

$(TARGET): m_music.cpp $(HEADERS) config.rc music_config.json
	windres config.rc -O coff -o config.res
	$(CXX) $(CXXFLAGS) -shared -s m_music.cpp config.res -o $@ $(LIBS)
	@del /Q config.res

test: $(TARGET) test.cpp
	$(CXX) $(CXXFLAGS) test.cpp -o test.exe $(LIBS)
	.\test.exe

clean:
	@if exist $(TARGET) del /Q $(TARGET)
	@if exist test.exe del /Q test.exe

.PHONY: all test clean
