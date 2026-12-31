// Copyright (C) 2026 JVK3R and Jobee'sLair contributors
// SPDX-License-Identifier: GPL-3.0-or-later
//
// The download service's JSON: a small reader and writer for its control requests and its state file. Own code.
// Depth is capped at 32 and numbers are doubles (sizes up to 2^53 stay exact, as in JavaScript).
#pragma once
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <utility>
#include <vector>

namespace jl {
struct Json {
  enum Type { Null, Bool, Number, String, Array, Object } type = Null;
  bool boolean = false;
  double number = 0;
  std::string text;
  std::vector<Json> items;
  std::vector<std::pair<std::string, Json>> fields;

  Json() = default;
  static Json of(bool value) { Json j; j.type = Bool; j.boolean = value; return j; }
  static Json of(double value) { Json j; j.type = Number; j.number = value; return j; }
  static Json of(std::uint64_t value) { return of(static_cast<double>(value)); }
  static Json of(int value) { return of(static_cast<double>(value)); }
  static Json of(unsigned value) { return of(static_cast<double>(value)); }
  static Json of(const std::string& value) { Json j; j.type = String; j.text = value; return j; }
  static Json of(const char* value) { return of(std::string(value ? value : "")); }
  static Json array() { Json j; j.type = Array; return j; }
  static Json object() { Json j; j.type = Object; return j; }

  const Json* get(const std::string& key) const {
    if (type != Object) return nullptr;
    for (const auto& [name, value] : fields) if (name == key) return &value;
    return nullptr;
  }
  Json& set(const std::string& key, Json value) {
    for (auto& [name, existing] : fields) if (name == key) { existing = std::move(value); return *this; }
    fields.emplace_back(key, std::move(value));
    return *this;
  }
  Json& push(Json value) { items.push_back(std::move(value)); return *this; }
  std::string str(const std::string& key, const std::string& otherwise = {}) const {
    const Json* v = get(key);
    return v && v->type == String ? v->text : otherwise;
  }
  double num(const std::string& key, double otherwise = 0) const {
    const Json* v = get(key);
    return v && v->type == Number ? v->number : otherwise;
  }
  bool flag(const std::string& key, bool otherwise = false) const {
    const Json* v = get(key);
    return v && v->type == Bool ? v->boolean : otherwise;
  }
};

class JsonReader {
public:
  explicit JsonReader(const std::string& input) : s_(input) {}
  bool parse(Json& out) {
    if (!value(out, 0)) return false;
    space();
    return at_ == s_.size();
  }
private:
  const std::string& s_;
  std::size_t at_ = 0;
  void space() { while (at_ < s_.size() && (s_[at_] == ' ' || s_[at_] == '\t' || s_[at_] == '\n' || s_[at_] == '\r')) ++at_; }
  bool literal(const char* word) {
    std::size_t n = 0;
    while (word[n]) ++n;
    if (s_.compare(at_, n, word) != 0) return false;
    at_ += n;
    return true;
  }
  static void utf8(std::string& out, unsigned code) {
    if (code < 0x80) out.push_back(static_cast<char>(code));
    else if (code < 0x800) { out.push_back(static_cast<char>(0xC0 | (code >> 6))); out.push_back(static_cast<char>(0x80 | (code & 0x3F))); }
    else if (code < 0x10000) {
      out.push_back(static_cast<char>(0xE0 | (code >> 12))); out.push_back(static_cast<char>(0x80 | ((code >> 6) & 0x3F)));
      out.push_back(static_cast<char>(0x80 | (code & 0x3F)));
    } else {
      out.push_back(static_cast<char>(0xF0 | (code >> 18))); out.push_back(static_cast<char>(0x80 | ((code >> 12) & 0x3F)));
      out.push_back(static_cast<char>(0x80 | ((code >> 6) & 0x3F))); out.push_back(static_cast<char>(0x80 | (code & 0x3F)));
    }
  }
  bool hex4(unsigned& code) {
    if (at_ + 4 > s_.size()) return false;
    code = 0;
    for (int i = 0; i < 4; ++i) {
      const char c = s_[at_++];
      code <<= 4;
      if (c >= '0' && c <= '9') code |= static_cast<unsigned>(c - '0');
      else if (c >= 'a' && c <= 'f') code |= static_cast<unsigned>(c - 'a' + 10);
      else if (c >= 'A' && c <= 'F') code |= static_cast<unsigned>(c - 'A' + 10);
      else return false;
    }
    return true;
  }
  bool string(std::string& out) {
    if (at_ >= s_.size() || s_[at_] != '"') return false;
    ++at_;
    while (at_ < s_.size()) {
      const char c = s_[at_++];
      if (c == '"') return true;
      if (static_cast<unsigned char>(c) < 0x20) return false;
      if (c != '\\') { out.push_back(c); continue; }
      if (at_ >= s_.size()) return false;
      const char e = s_[at_++];
      switch (e) {
        case '"': out.push_back('"'); break;
        case '\\': out.push_back('\\'); break;
        case '/': out.push_back('/'); break;
        case 'b': out.push_back('\b'); break;
        case 'f': out.push_back('\f'); break;
        case 'n': out.push_back('\n'); break;
        case 'r': out.push_back('\r'); break;
        case 't': out.push_back('\t'); break;
        case 'u': {
          unsigned code;
          if (!hex4(code)) return false;
          if (code >= 0xD800 && code < 0xDC00) {
            unsigned low;
            if (at_ + 2 > s_.size() || s_[at_] != '\\' || s_[at_ + 1] != 'u') return false;
            at_ += 2;
            if (!hex4(low) || low < 0xDC00 || low > 0xDFFF) return false;
            code = 0x10000 + ((code - 0xD800) << 10) + (low - 0xDC00);
          }
          utf8(out, code);
          break;
        }
        default: return false;
      }
    }
    return false;
  }
  bool value(Json& out, int depth) {
    if (depth > 32) return false;
    space();
    if (at_ >= s_.size()) return false;
    const char c = s_[at_];
    if (c == 'n') { out = Json(); return literal("null"); }
    if (c == 't') { out = Json::of(true); return literal("true"); }
    if (c == 'f') { out = Json::of(false); return literal("false"); }
    if (c == '"') { out = Json(); out.type = Json::String; return string(out.text); }
    if (c == '[') {
      out = Json::array();
      ++at_;
      space();
      if (at_ < s_.size() && s_[at_] == ']') { ++at_; return true; }
      for (;;) {
        Json item;
        if (!value(item, depth + 1)) return false;
        out.items.push_back(std::move(item));
        space();
        if (at_ >= s_.size()) return false;
        if (s_[at_] == ',') { ++at_; continue; }
        if (s_[at_] == ']') { ++at_; return true; }
        return false;
      }
    }
    if (c == '{') {
      out = Json::object();
      ++at_;
      space();
      if (at_ < s_.size() && s_[at_] == '}') { ++at_; return true; }
      for (;;) {
        space();
        std::string key;
        if (!string(key)) return false;
        space();
        if (at_ >= s_.size() || s_[at_] != ':') return false;
        ++at_;
        Json item;
        if (!value(item, depth + 1)) return false;
        out.fields.emplace_back(std::move(key), std::move(item));
        space();
        if (at_ >= s_.size()) return false;
        if (s_[at_] == ',') { ++at_; continue; }
        if (s_[at_] == '}') { ++at_; return true; }
        return false;
      }
    }
    if (c == '-' || (c >= '0' && c <= '9')) {
      const char* begin = s_.c_str() + at_;
      char* end = nullptr;
      const double number = std::strtod(begin, &end);
      if (end == begin || !std::isfinite(number)) return false;
      at_ += static_cast<std::size_t>(end - begin);
      out = Json::of(number);
      return true;
    }
    return false;
  }
};

inline void write_json(const Json& j, std::string& out) {
  switch (j.type) {
    case Json::Null: out += "null"; return;
    case Json::Bool: out += j.boolean ? "true" : "false"; return;
    case Json::Number: {
      char buffer[40];
      if (std::floor(j.number) == j.number && std::fabs(j.number) < 9007199254740992.0)
        std::snprintf(buffer, sizeof buffer, "%lld", static_cast<long long>(j.number));
      else std::snprintf(buffer, sizeof buffer, "%.6g", j.number);
      out += buffer;
      return;
    }
    case Json::String:
      out.push_back('"');
      for (const char c : j.text) {
        if (c == '"') out += "\\\"";
        else if (c == '\\') out += "\\\\";
        else if (c == '\n') out += "\\n";
        else if (c == '\r') out += "\\r";
        else if (c == '\t') out += "\\t";
        else if (static_cast<unsigned char>(c) < 0x20) { char e[8]; std::snprintf(e, sizeof e, "\\u%04x", c); out += e; }
        else out.push_back(c);
      }
      out.push_back('"');
      return;
    case Json::Array:
      out.push_back('[');
      for (std::size_t i = 0; i < j.items.size(); ++i) { if (i) out.push_back(','); write_json(j.items[i], out); }
      out.push_back(']');
      return;
    case Json::Object:
      out.push_back('{');
      for (std::size_t i = 0; i < j.fields.size(); ++i) {
        if (i) out.push_back(',');
        write_json(Json::of(j.fields[i].first), out);
        out.push_back(':');
        write_json(j.fields[i].second, out);
      }
      out.push_back('}');
      return;
  }
}

inline std::string dump(const Json& j) { std::string out; write_json(j, out); return out; }
} // namespace jl
