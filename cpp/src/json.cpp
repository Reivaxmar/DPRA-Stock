#include "dpra_market/json.hpp"

#include <cmath>
#include <cstdint>
#include <locale>
#include <sstream>

namespace dpra {
namespace {

class Parser {
 public:
  explicit Parser(const std::string& text) : text_(text) {}

  Json document() {
    Json value = parse_value(0);
    skip_space();
    if (pos_ != text_.size()) fail("unexpected text after the value");
    return value;
  }

 private:
  const std::string& text_;
  std::size_t pos_ = 0;

  [[noreturn]] void fail(const std::string& what) const {
    throw JsonError("invalid JSON at offset " + std::to_string(pos_) + ": " + what);
  }

  void skip_space() {
    while (pos_ < text_.size() && (text_[pos_] == ' ' || text_[pos_] == '\t' || text_[pos_] == '\n' || text_[pos_] == '\r')) ++pos_;
  }

  char peek() {
    skip_space();
    if (pos_ >= text_.size()) fail("unexpected end");
    return text_[pos_];
  }

  void expect_word(const char* word) {
    for (const char* c = word; *c; ++c, ++pos_) {
      if (pos_ >= text_.size() || text_[pos_] != *c) fail(std::string("expected ") + word);
    }
  }

  Json parse_value(int depth) {
    if (depth > 200) fail("too deeply nested");
    char c = peek();
    switch (c) {
      case '{': return parse_object(depth);
      case '[': return parse_array(depth);
      case '"': return Json(parse_string());
      case 't': expect_word("true"); return Json(true);
      case 'f': expect_word("false"); return Json(false);
      case 'n': expect_word("null"); return Json(nullptr);
      default:
        if (c == '-' || (c >= '0' && c <= '9')) return parse_number();
        fail(std::string("unexpected character '") + c + "'");
    }
  }

  Json parse_object(int depth) {
    ++pos_;  // {
    Json::Object members;
    if (peek() == '}') {
      ++pos_;
      return Json(std::move(members));
    }
    for (;;) {
      if (peek() != '"') fail("expected a key");
      std::string key = parse_string();
      if (peek() != ':') fail("expected ':'");
      ++pos_;
      members.emplace_back(std::move(key), parse_value(depth + 1));
      char next = peek();
      ++pos_;
      if (next == '}') return Json(std::move(members));
      if (next != ',') fail("expected ',' or '}'");
    }
  }

  Json parse_array(int depth) {
    ++pos_;  // [
    Json::Array items;
    if (peek() == ']') {
      ++pos_;
      return Json(std::move(items));
    }
    for (;;) {
      items.push_back(parse_value(depth + 1));
      char next = peek();
      ++pos_;
      if (next == ']') return Json(std::move(items));
      if (next != ',') fail("expected ',' or ']'");
    }
  }

  static void append_utf8(std::string& out, std::uint32_t cp) {
    if (cp < 0x80) {
      out += static_cast<char>(cp);
    } else if (cp < 0x800) {
      out += static_cast<char>(0xC0 | (cp >> 6));
      out += static_cast<char>(0x80 | (cp & 0x3F));
    } else if (cp < 0x10000) {
      out += static_cast<char>(0xE0 | (cp >> 12));
      out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
      out += static_cast<char>(0x80 | (cp & 0x3F));
    } else {
      out += static_cast<char>(0xF0 | (cp >> 18));
      out += static_cast<char>(0x80 | ((cp >> 12) & 0x3F));
      out += static_cast<char>(0x80 | ((cp >> 6) & 0x3F));
      out += static_cast<char>(0x80 | (cp & 0x3F));
    }
  }

  std::uint32_t hex4() {
    if (pos_ + 4 > text_.size()) fail("short \\u escape");
    std::uint32_t value = 0;
    for (int i = 0; i < 4; ++i) {
      char h = text_[pos_++];
      value <<= 4;
      if (h >= '0' && h <= '9') value |= static_cast<std::uint32_t>(h - '0');
      else if (h >= 'a' && h <= 'f') value |= static_cast<std::uint32_t>(h - 'a' + 10);
      else if (h >= 'A' && h <= 'F') value |= static_cast<std::uint32_t>(h - 'A' + 10);
      else fail("bad \\u escape");
    }
    return value;
  }

  std::string parse_string() {
    ++pos_;  // "
    std::string out;
    for (;;) {
      if (pos_ >= text_.size()) fail("unterminated string");
      char c = text_[pos_++];
      if (c == '"') return out;
      if (static_cast<unsigned char>(c) < 0x20) fail("control character in string");
      if (c != '\\') {
        out += c;
        continue;
      }
      if (pos_ >= text_.size()) fail("unterminated escape");
      char e = text_[pos_++];
      switch (e) {
        case '"': out += '"'; break;
        case '\\': out += '\\'; break;
        case '/': out += '/'; break;
        case 'b': out += '\b'; break;
        case 'f': out += '\f'; break;
        case 'n': out += '\n'; break;
        case 'r': out += '\r'; break;
        case 't': out += '\t'; break;
        case 'u': {
          std::uint32_t cp = hex4();
          if (cp >= 0xD800 && cp <= 0xDBFF && pos_ + 6 <= text_.size() && text_[pos_] == '\\' && text_[pos_ + 1] == 'u') {
            pos_ += 2;
            std::uint32_t low = hex4();
            if (low >= 0xDC00 && low <= 0xDFFF) cp = 0x10000 + ((cp - 0xD800) << 10) + (low - 0xDC00);
            else fail("bad surrogate pair");
          }
          append_utf8(out, cp);
          break;
        }
        default: fail("bad escape");
      }
    }
  }

  Json parse_number() {
    std::size_t start = pos_;
    if (text_[pos_] == '-') ++pos_;
    auto digits = [&] {
      std::size_t from = pos_;
      while (pos_ < text_.size() && text_[pos_] >= '0' && text_[pos_] <= '9') ++pos_;
      if (pos_ == from) fail("expected a digit");
    };
    digits();
    if (pos_ < text_.size() && text_[pos_] == '.') {
      ++pos_;
      digits();
    }
    if (pos_ < text_.size() && (text_[pos_] == 'e' || text_[pos_] == 'E')) {
      ++pos_;
      if (pos_ < text_.size() && (text_[pos_] == '+' || text_[pos_] == '-')) ++pos_;
      digits();
    }
    std::istringstream in(text_.substr(start, pos_ - start));
    in.imbue(std::locale::classic());
    double value = 0;
    in >> value;
    return Json(value);
  }
};

void dump_string(std::ostringstream& out, const std::string& s) {
  out << '"';
  for (char c : s) {
    switch (c) {
      case '"': out << "\\\""; break;
      case '\\': out << "\\\\"; break;
      case '\n': out << "\\n"; break;
      case '\r': out << "\\r"; break;
      case '\t': out << "\\t"; break;
      case '\b': out << "\\b"; break;
      case '\f': out << "\\f"; break;
      default:
        if (static_cast<unsigned char>(c) < 0x20) {
          static const char* hex = "0123456789abcdef";
          out << "\\u00" << hex[(c >> 4) & 0xF] << hex[c & 0xF];
        } else {
          out << c;
        }
    }
  }
  out << '"';
}

void dump_value(std::ostringstream& out, const Json& value) {
  switch (value.type()) {
    case Json::Type::Null: out << "null"; break;
    case Json::Type::Bool: out << (value.as_bool() ? "true" : "false"); break;
    case Json::Type::Number: {
      double n = value.as_number();
      if (!std::isfinite(n)) out << "null";
      else if (n == std::floor(n) && std::fabs(n) < 9007199254740992.0) out << static_cast<long long>(n);
      else out << n;
      break;
    }
    case Json::Type::String: dump_string(out, value.as_string()); break;
    case Json::Type::Array: {
      out << '[';
      bool first = true;
      for (const Json& item : value.as_array()) {
        if (!first) out << ',';
        first = false;
        dump_value(out, item);
      }
      out << ']';
      break;
    }
    case Json::Type::Object: {
      out << '{';
      bool first = true;
      for (const auto& [key, item] : value.as_object()) {
        if (!first) out << ',';
        first = false;
        dump_string(out, key);
        out << ':';
        dump_value(out, item);
      }
      out << '}';
      break;
    }
  }
}

const Json& null_value() {
  static const Json null;
  return null;
}

}  // namespace

Json Json::parse(const std::string& text) { return Parser(text).document(); }

std::string Json::dump() const {
  std::ostringstream out;
  out.imbue(std::locale::classic());
  out.precision(17);
  dump_value(out, *this);
  return out.str();
}

bool Json::as_bool() const {
  if (type_ != Type::Bool) throw JsonError("expected a boolean");
  return bool_;
}

double Json::as_number() const {
  if (type_ != Type::Number) throw JsonError("expected a number");
  return number_;
}

long long Json::as_int() const { return static_cast<long long>(std::llround(as_number())); }

const std::string& Json::as_string() const {
  if (type_ != Type::String) throw JsonError("expected a string");
  return string_;
}

const Json::Array& Json::as_array() const {
  if (type_ != Type::Array) throw JsonError("expected an array");
  return array_;
}

const Json::Object& Json::as_object() const {
  if (type_ != Type::Object) throw JsonError("expected an object");
  return object_;
}

bool Json::contains(const std::string& key) const {
  if (type_ != Type::Object) return false;
  for (const auto& member : object_) {
    if (member.first == key) return true;
  }
  return false;
}

const Json& Json::operator[](const std::string& key) const {
  if (type_ != Type::Object) return null_value();
  for (const auto& member : object_) {
    if (member.first == key) return member.second;
  }
  return null_value();
}

Json& Json::set(const std::string& key, Json value) {
  if (type_ == Type::Null) type_ = Type::Object;
  if (type_ != Type::Object) throw JsonError("set() needs an object");
  for (auto& member : object_) {
    if (member.first == key) return member.second = std::move(value);
  }
  object_.emplace_back(key, std::move(value));
  return object_.back().second;
}

}  // namespace dpra
