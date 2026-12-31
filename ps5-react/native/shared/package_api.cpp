// Copyright (C) 2026 half144 and PS5 React contributors
// SPDX-License-Identifier: GPL-3.0-or-later
// Additional attribution term: see LICENSE-ATTRIBUTION.
#include "host_api.hpp"
#include "packages.hpp"
#include <climits>
#include <cstring>

namespace {
// The installer runs with every right, so it takes only a plainly written .pkg or .fpkg on a drive.
bool package_path(JSContext* ctx, JSValueConst value, std::string& out) {
  if (!JS_IsString(value)) return false;
  std::size_t length = 0;
  const char* input = JS_ToCStringLen(ctx, &length, value);
  if (!input) return false;
  char resolved[PATH_MAX];
  const bool package = (length > 4 && !std::strcmp(input + length - 4, ".pkg")) || (length > 5 && !std::strcmp(input + length - 5, ".fpkg"));
  const bool ok = package && length < PATH_MAX && !std::memchr(input, 0, length) &&
                  !std::strstr(input, "/../") && host::resolve_path(input, resolved, sizeof resolved) &&
                  (!std::strncmp(resolved, "/data/", 6) || !std::strncmp(resolved, "/mnt/usb", 8) || !std::strncmp(resolved, "/mnt/ext", 8));
  if (ok) out = resolved;
  JS_FreeCString(ctx, input);
  return ok;
}
JSValue install(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  std::string path;
  if (argc < 1 || !package_path(ctx, argv[0], path))
    return JS_ThrowTypeError(ctx, "packages.install: expected a .pkg or .fpkg path under /data, /mnt/usb or /mnt/ext");
  std::string name;
  if (argc > 1 && JS_IsString(argv[1])) {
    const char* value = JS_ToCString(ctx, argv[1]);
    if (value) { name = value; JS_FreeCString(ctx, value); }
  }
  if (name.find('\n') != std::string::npos || name.size() > 200) return JS_ThrowTypeError(ctx, "packages.install: name must be one line of at most 200 bytes");
  std::string error;
  const auto id = packages::install(std::move(path), std::move(name), error);
  if (!id) return JS_ThrowPlainError(ctx, "packages.install: %s", error.c_str());
  return JS_NewUint32(ctx, id);
}
// MODIFIED (Jobee'sLair 1.0.2): installStream(url, name, {size, headers, connections, ringMiB}) and relink(id, url).
bool line_text(JSContext* ctx, JSValueConst value, std::string& out, std::size_t limit) {
  if (!JS_IsString(value)) return false;
  std::size_t length = 0;
  const char* input = JS_ToCStringLen(ctx, &length, value);
  if (!input) return false;
  const bool ok = length <= limit && !std::memchr(input, 0, length) && !std::memchr(input, '\n', length) && !std::memchr(input, '\r', length);
  if (ok) out.assign(input, length);
  JS_FreeCString(ctx, input);
  return ok;
}
JSValue install_stream(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  packages::Stream stream;
  std::string name;
  if (argc < 3 || !line_text(ctx, argv[0], stream.url, 8192) || !(stream.url.starts_with("https://") || stream.url.starts_with("http://")) ||
      !line_text(ctx, argv[1], name, 200) || !JS_IsObject(argv[2]))
    return JS_ThrowTypeError(ctx, "packages.installStream: expected an http(s) link, a name and options");
  JSValue value = JS_GetPropertyStr(ctx, argv[2], "size");
  double number = 0;
  if (JS_IsNumber(value) && !JS_ToFloat64(ctx, &number, value) && number > 0 && number < 9007199254740992.0) stream.size = static_cast<std::uint64_t>(number);
  JS_FreeValue(ctx, value);
  value = JS_GetPropertyStr(ctx, argv[2], "connections");
  if (JS_IsNumber(value) && !JS_ToFloat64(ctx, &number, value) && number >= 1 && number <= 16) stream.connections = static_cast<unsigned>(number);
  JS_FreeValue(ctx, value);
  value = JS_GetPropertyStr(ctx, argv[2], "ringMiB");
  if (JS_IsNumber(value) && !JS_ToFloat64(ctx, &number, value) && number >= 16 && number <= 512) stream.ring_mib = static_cast<unsigned>(number);
  JS_FreeValue(ctx, value);
  value = JS_GetPropertyStr(ctx, argv[2], "headers");
  bool valid = true;
  if (JS_IsArray(value)) {
    JSValue length_value = JS_GetPropertyStr(ctx, value, "length");
    std::uint32_t count = 0;
    JS_ToUint32(ctx, &count, length_value);
    JS_FreeValue(ctx, length_value);
    if (count > 16) valid = false;
    for (std::uint32_t i = 0; valid && i < count; ++i) {
      JSValue item = JS_GetPropertyUint32(ctx, value, i);
      std::string header;
      valid = line_text(ctx, item, header, 2200) && header.find(':') != std::string::npos;
      if (valid) stream.headers.push_back(std::move(header));
      JS_FreeValue(ctx, item);
    }
  }
  JS_FreeValue(ctx, value);
  if (!valid) return JS_ThrowTypeError(ctx, "packages.installStream: headers must be at most 16 \"Name: value\" lines");
  std::string error;
  const auto id = packages::install_stream(std::move(stream), std::move(name), error);
  if (!id) return JS_ThrowPlainError(ctx, "packages.installStream: %s", error.c_str());
  return JS_NewUint32(ctx, id);
}
JSValue relink(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  std::uint32_t id = 0;
  std::string url;
  if (argc < 2 || JS_ToUint32(ctx, &id, argv[0]) || !line_text(ctx, argv[1], url, 8192)) return JS_ThrowTypeError(ctx, "packages.relink: expected task id and link");
  return JS_NewBool(ctx, packages::relink(id, url));
}
JSValue cancel(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv) {
  std::uint32_t id = 0;
  if (!argc || JS_ToUint32(ctx, &id, argv[0])) return JS_ThrowTypeError(ctx, "packages.cancel: expected task id");
  packages::cancel(id);
  return JS_UNDEFINED;
}
JSValue poll(JSContext* ctx, JSValueConst, int, JSValueConst*) {
  JSValue out = JS_NewArray(ctx);
  std::uint32_t index = 0;
  for (const auto& snapshot : packages::poll()) {
    JSValue item = JS_NewObject(ctx);
    JS_SetPropertyStr(ctx, item, "id", JS_NewUint32(ctx, snapshot.id));
    JS_SetPropertyStr(ctx, item, "state", JS_NewString(ctx, snapshot.state.c_str()));
    JS_SetPropertyStr(ctx, item, "error", JS_NewString(ctx, snapshot.error.c_str()));
    JS_SetPropertyStr(ctx, item, "contentId", JS_NewString(ctx, snapshot.content_id.c_str()));
    JS_SetPropertyStr(ctx, item, "status", JS_NewString(ctx, snapshot.status.c_str()));
    JS_SetPropertyStr(ctx, item, "written", JS_NewFloat64(ctx, static_cast<double>(snapshot.written)));
    JS_SetPropertyStr(ctx, item, "total", snapshot.total ? JS_NewFloat64(ctx, static_cast<double>(snapshot.total)) : JS_NULL);
    JS_SetPropertyStr(ctx, item, "needsLink", JS_NewBool(ctx, snapshot.needs_link));
    JS_SetPropertyStr(ctx, item, "served", JS_NewFloat64(ctx, static_cast<double>(snapshot.served)));
    JS_SetPropertyStr(ctx, item, "fetched", JS_NewFloat64(ctx, static_cast<double>(snapshot.fetched)));
    JS_SetPropertyStr(ctx, item, "relinks", JS_NewUint32(ctx, snapshot.relinks));
    JS_SetPropertyUint32(ctx, out, index++, item);
  }
  return out;
}
}

JSValue ps5_react_package_api(JSContext* ctx) {
  JSValue api = JS_NewObject(ctx);
  JS_SetPropertyStr(ctx, api, "install", JS_NewCFunction(ctx, install, "install", 2));
  JS_SetPropertyStr(ctx, api, "cancel", JS_NewCFunction(ctx, cancel, "cancel", 1));
  JS_SetPropertyStr(ctx, api, "installStream", JS_NewCFunction(ctx, install_stream, "installStream", 3));
  JS_SetPropertyStr(ctx, api, "relink", JS_NewCFunction(ctx, relink, "relink", 2));
  JS_SetPropertyStr(ctx, api, "poll", JS_NewCFunction(ctx, poll, "poll", 0));
  return api;
}
