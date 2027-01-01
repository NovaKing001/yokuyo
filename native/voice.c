/*
 * Talks to VOICEVOX CORE for the app, as a program of its own: a crash never touches the app.
 *
 *   yokuyo-voice <folder>
 *
 * The folder holds what the app downloaded: the two libraries named below, dict/ and voice.vvm.
 * Requests on stdin:  "<what> <style> <bytes>\n" and then that many bytes
 *   phrases   a sentence                     -> accent phrases, JSON
 *   pitch     accent phrases with new drops  -> the same with new pitch and lengths, JSON
 *   speak     an audio query, JSON           -> a WAV file
 * Answers on stdout:  "ok <bytes>\n" or "error <bytes>\n" and then that many bytes. "ok 0\n" comes once at the start.
 */
#include <stdbool.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/* On Windows, native/utf8.rc makes every path UTF-8, as it is elsewhere. */
#ifdef _WIN32
#include <fcntl.h>
#include <io.h>
#include <windows.h>
#define CORE "voicevox_core.dll"
#define RUNTIME "voicevox_onnxruntime.dll"
static void *open_library(const char *path) { return (void *)LoadLibraryExA(path, NULL, LOAD_WITH_ALTERED_SEARCH_PATH); }
static void *find(void *lib, const char *name) { return (void *)GetProcAddress((HMODULE)lib, name); }
static const char *library_error(void) {
  static char text[64];
  snprintf(text, sizeof text, "%s: Windows error %lu", CORE, GetLastError());
  return text;
}
#else
#include <dlfcn.h>
#ifdef __APPLE__
#define CORE "libvoicevox_core.dylib"
#define RUNTIME "libvoicevox_onnxruntime.dylib"
#else
#define CORE "libvoicevox_core.so"
#define RUNTIME "libvoicevox_onnxruntime.so"
#endif
static void *open_library(const char *path) { return dlopen(path, RTLD_NOW | RTLD_LOCAL); }
static void *find(void *lib, const char *name) { return dlsym(lib, name); }
static const char *library_error(void) { return dlerror(); }
#endif

/* The few parts of voicevox_core.h (0.17, MIT, Copyright (c) 2021 Hiroshiba Kazuyuki) that are used here. */
typedef int32_t Result;
typedef struct { const char *filename; } LoadOptions;
typedef struct { int32_t acceleration_mode; uint16_t cpu_num_threads; } InitOptions;
typedef struct { int32_t on_existing; } ModelOptions;
typedef struct { bool upspeak; } SpeakOptions;

static Result (*onnxruntime_load_once)(LoadOptions, const void **);
static Result (*open_jtalk_rc_new)(const char *, void **);
static InitOptions (*make_default_initialize_options)(void);
static Result (*synthesizer_new)(const void *, const void *, InitOptions, void **);
static Result (*voice_model_file_open)(const char *, void **);
static ModelOptions (*make_default_load_voice_model_options)(void);
static Result (*synthesizer_load_voice_model)(const void *, const void *, ModelOptions);
static Result (*synthesizer_create_accent_phrases)(const void *, const char *, uint32_t, char **);
static Result (*synthesizer_replace_mora_data)(const void *, const char *, uint32_t, char **);
static SpeakOptions (*make_default_synthesis_options)(void);
static Result (*synthesizer_synthesis)(const void *, const char *, uint32_t, SpeakOptions, uintptr_t *, uint8_t **);
static void (*string_free)(char *);
static void (*bytes_free)(uint8_t *);
static const char *(*error_result_to_message)(Result);

static void answer(const char *how, const void *body, size_t n) {
  printf("%s %zu\n", how, n);
  fwrite(body, 1, n, stdout);
  fflush(stdout);
}
static void fail(const char *why) { answer("error", why, strlen(why)); }
static _Noreturn void stop(const char *why) {
  fail(why);
  exit(1);
}
static void check(Result r) {
  if (r) stop(error_result_to_message(r));
}

int main(int argc, char **argv) {
  if (argc != 2) {
    fputs("yokuyo-voice <folder>\n", stderr);
    return 2;
  }
  char lib[4096], runtime[4096], dict[4096], model[4096];
  if (strlen(argv[1]) > 4000) return 2;
  snprintf(lib, sizeof lib, "%s/" CORE, argv[1]);
  snprintf(runtime, sizeof runtime, "%s/" RUNTIME, argv[1]);
  snprintf(dict, sizeof dict, "%s/dict", argv[1]);
  snprintf(model, sizeof model, "%s/voice.vvm", argv[1]);

#ifdef _WIN32
  /* or Windows would change the line ends inside a recording */
  _setmode(_fileno(stdin), _O_BINARY);
  _setmode(_fileno(stdout), _O_BINARY);
#endif
  void *core = open_library(lib);
  if (!core) stop(library_error());
#define FIND(name) \
  if (!(*(void **)&name = find(core, "voicevox_" #name))) stop("voicevox_" #name " is missing")
  FIND(error_result_to_message);
  FIND(onnxruntime_load_once);
  FIND(open_jtalk_rc_new);
  FIND(make_default_initialize_options);
  FIND(synthesizer_new);
  FIND(voice_model_file_open);
  FIND(make_default_load_voice_model_options);
  FIND(synthesizer_load_voice_model);
  FIND(synthesizer_create_accent_phrases);
  FIND(synthesizer_replace_mora_data);
  FIND(make_default_synthesis_options);
  FIND(synthesizer_synthesis);
  FIND(string_free);
  FIND(bytes_free);

  const void *onnx;
  void *jtalk, *file, *voice;
  check(onnxruntime_load_once((LoadOptions){runtime}, &onnx));
  check(open_jtalk_rc_new(dict, &jtalk));
  InitOptions init = make_default_initialize_options();
  init.acceleration_mode = 1; /* the processor: a graphics card would need another runtime */
  check(synthesizer_new(onnx, jtalk, init, &voice));
  check(voice_model_file_open(model, &file));
  check(synthesizer_load_voice_model(voice, file, make_default_load_voice_model_options()));
  answer("ok", "", 0);

  char head[64], what[16];
  uint32_t style;
  size_t n;
  while (fgets(head, sizeof head, stdin)) {
    if (sscanf(head, "%15s %u %zu", what, &style, &n) != 3 || n > 4u << 20) stop("bad request");
    char *body = malloc(n + 1);
    if (!body || fread(body, 1, n, stdin) != n) stop("cut off");
    body[n] = 0;
    char *json = NULL;
    uint8_t *wav = NULL;
    uintptr_t size = 0;
    Result r;
    if (!strcmp(what, "phrases")) r = synthesizer_create_accent_phrases(voice, body, style, &json);
    else if (!strcmp(what, "pitch")) r = synthesizer_replace_mora_data(voice, body, style, &json);
    else if (!strcmp(what, "speak")) r = synthesizer_synthesis(voice, body, style, make_default_synthesis_options(), &size, &wav);
    else stop("bad request");
    if (r) fail(error_result_to_message(r));
    else if (json) answer("ok", json, strlen(json));
    else answer("ok", wav, size);
    if (json) string_free(json);
    if (wav) bytes_free(wav);
    free(body);
  }
  return 0;
}
