#pragma once
// A small JSON value, enough for the DPRA market API, so the SDK needs no
// JSON library. Objects keep their keys in order.

#include <cstddef>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>

namespace dpra {

/** Thrown by Json::parse for text that is not JSON, and by the as_* accessors for the wrong type. */
class JsonError : public std::runtime_error {
 public:
  using std::runtime_error::runtime_error;
};

class Json {
 public:
  enum class Type { Null, Bool, Number, String, Array, Object };
  using Array = std::vector<Json>;
  using Object = std::vector<std::pair<std::string, Json>>;

  Json() = default;
  Json(std::nullptr_t) {}
  Json(bool value) : type_(Type::Bool), bool_(value) {}
  Json(int value) : type_(Type::Number), number_(value) {}
  Json(long value) : type_(Type::Number), number_(static_cast<double>(value)) {}
  Json(long long value) : type_(Type::Number), number_(static_cast<double>(value)) {}
  Json(double value) : type_(Type::Number), number_(value) {}
  Json(const char* value) : type_(Type::String), string_(value) {}
  Json(std::string value) : type_(Type::String), string_(std::move(value)) {}
  Json(Array value) : type_(Type::Array), array_(std::move(value)) {}
  Json(Object value) : type_(Type::Object), object_(std::move(value)) {}

  /** Parses JSON text. Throws JsonError if it is not JSON. */
  static Json parse(const std::string& text);
  /** The value as compact JSON text. */
  std::string dump() const;

  Type type() const { return type_; }
  bool is_null() const { return type_ == Type::Null; }
  bool is_bool() const { return type_ == Type::Bool; }
  bool is_number() const { return type_ == Type::Number; }
  bool is_string() const { return type_ == Type::String; }
  bool is_array() const { return type_ == Type::Array; }
  bool is_object() const { return type_ == Type::Object; }

  bool as_bool() const;
  double as_number() const;
  /** The number, rounded to the nearest whole number. */
  long long as_int() const;
  const std::string& as_string() const;
  const Array& as_array() const;
  const Object& as_object() const;

  /** Whether this is an object with `key`. */
  bool contains(const std::string& key) const;
  /** The member `key`, or a null value if this is not an object or has no such key. */
  const Json& operator[](const std::string& key) const;
  const Json& operator[](const char* key) const { return (*this)[std::string(key)]; }
  /** Sets the member `key` of an object (a null value becomes an empty object). */
  Json& set(const std::string& key, Json value);

 private:
  Type type_ = Type::Null;
  bool bool_ = false;
  double number_ = 0;
  std::string string_;
  Array array_;
  Object object_;
};

}  // namespace dpra
