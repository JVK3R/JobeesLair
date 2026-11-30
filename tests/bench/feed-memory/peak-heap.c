// A QuickJS runner that counts the script heap: every allocation the runtime makes goes through the counters
// below, so a script can read the live bytes and the peak (__heap() -> [live, peak]), start a new peak
// (__resetPeak()), run the cycle collector (__gc()) and read a file as the host does (__readFile(path)).
// Built by run.mjs from ps5-react's QuickJS source, the engine the console runs. Usage: peak-heap <module.mjs> [args...]
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "quickjs.h"
#include "quickjs-libc.h"
#include "cutils.h"

static size_t heap_live, heap_peak;

static void heap_add(void *p) {
  if (!p) return;
  heap_live += js__malloc_usable_size(p);
  if (heap_live > heap_peak) heap_peak = heap_live;
}
static void *count_calloc(void *opaque, size_t count, size_t size) { void *p = calloc(count, size); heap_add(p); return p; }
static void *count_malloc(void *opaque, size_t size) { void *p = malloc(size); heap_add(p); return p; }
static void count_free(void *opaque, void *p) {
  if (!p) return;
  heap_live -= js__malloc_usable_size(p);
  free(p);
}
static void *count_realloc(void *opaque, void *p, size_t size) {
  size_t old = p ? js__malloc_usable_size(p) : 0;
  void *q = realloc(p, size);
  if (!q) return NULL;  // the old block is untouched (or size was 0 and it was freed: QuickJS never asks for that)
  heap_live -= old;
  heap_add(q);
  return q;
}
static const JSMallocFunctions counting = { count_calloc, count_malloc, count_free, count_realloc, js__malloc_usable_size };

static JSValue js_heap(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  JSValue out = JS_NewArray(ctx);
  JS_SetPropertyUint32(ctx, out, 0, JS_NewFloat64(ctx, (double)heap_live));
  JS_SetPropertyUint32(ctx, out, 1, JS_NewFloat64(ctx, (double)heap_peak));
  return out;
}
static JSValue js_reset_peak(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  heap_peak = heap_live;
  return JS_UNDEFINED;
}
static JSValue js_gc(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  JS_RunGC(JS_GetRuntime(ctx));
  return JS_UNDEFINED;
}

// A file's text as the host's fs.readFile makes it: read into memory outside the script heap, then made a string.
static JSValue js_read_file(JSContext *ctx, JSValueConst this_val, int argc, JSValueConst *argv) {
  const char *path = JS_ToCString(ctx, argv[0]);
  if (!path) return JS_EXCEPTION;
  FILE *file = fopen(path, "rb");
  JS_FreeCString(ctx, path);
  if (!file) return JS_NULL;
  fseek(file, 0, SEEK_END);
  long size = ftell(file);
  fseek(file, 0, SEEK_SET);
  char *buffer = malloc(size > 0 ? size : 1);
  size_t length = buffer ? fread(buffer, 1, size, file) : 0;
  fclose(file);
  if (!buffer) return JS_ThrowOutOfMemory(ctx);
  JSValue text = JS_NewStringLen(ctx, buffer, length);
  free(buffer);
  return text;
}

static JSContext *new_context(JSRuntime *rt) {
  JSContext *ctx = JS_NewContext(rt);
  if (!ctx) return NULL;
  js_init_module_std(ctx, "qjs:std");
  js_init_module_os(ctx, "qjs:os");
  JSValue global = JS_GetGlobalObject(ctx);
  JS_SetPropertyStr(ctx, global, "__heap", JS_NewCFunction(ctx, js_heap, "__heap", 0));
  JS_SetPropertyStr(ctx, global, "__resetPeak", JS_NewCFunction(ctx, js_reset_peak, "__resetPeak", 0));
  JS_SetPropertyStr(ctx, global, "__readFile", JS_NewCFunction(ctx, js_read_file, "__readFile", 1));
  JS_SetPropertyStr(ctx, global, "__gc", JS_NewCFunction(ctx, js_gc, "__gc", 0));
  JS_FreeValue(ctx, global);
  return ctx;
}

int main(int argc, char **argv) {
  if (argc < 2) {
    fprintf(stderr, "usage: %s <module.mjs> [args...]\n", argv[0]);
    return 2;
  }
  JSRuntime *rt = JS_NewRuntime2(&counting, NULL);
  if (!rt) return 2;
  js_std_set_worker_new_context_func(new_context);
  js_std_init_handlers(rt);
  JSContext *ctx = new_context(rt);
  if (!ctx) return 2;
  JS_SetModuleLoaderFunc2(rt, NULL, js_module_loader, js_module_check_attributes, NULL);
  JS_SetHostPromiseRejectionTracker(rt, js_std_promise_rejection_tracker, NULL);
  js_std_add_helpers(ctx, argc - 1, argv + 1);

  size_t length;
  uint8_t *source = js_load_file(ctx, &length, argv[1]);
  if (!source) {
    perror(argv[1]);
    return 2;
  }
  int status = 0;
  JSValue value = JS_Eval(ctx, (const char *)source, length, argv[1], JS_EVAL_TYPE_MODULE | JS_EVAL_FLAG_COMPILE_ONLY);
  js_free(ctx, source);
  if (!JS_IsException(value) && js_module_set_import_meta(ctx, value, true, true) >= 0) {
    value = JS_EvalFunction(ctx, value);
    value = js_std_await(ctx, value);
  }
  if (JS_IsException(value)) {
    js_std_dump_error(ctx);
    status = 1;
  }
  JS_FreeValue(ctx, value);
  if (!status && js_std_loop(ctx)) status = 1;
  js_std_free_handlers(rt);
  JS_FreeContext(ctx);
  JS_FreeRuntime(rt);
  return status;
}
