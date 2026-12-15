cmake_minimum_required(VERSION 3.16)
project(dpra_stock_sdk LANGUAGES CXX)

find_package(CURL REQUIRED)
find_package(nlohmann_json 3.2.0 REQUIRED)

add_library(dpra_stock_sdk src/client.cpp)
target_include_directories(dpra_stock_sdk PUBLIC include)
target_compile_features(dpra_stock_sdk PUBLIC cxx_std_17)
target_link_libraries(dpra_stock_sdk PUBLIC CURL::libcurl nlohmann_json::nlohmann_json)

add_executable(dpra_stock_example ../examples/cpp_market.cpp)
target_link_libraries(dpra_stock_example PRIVATE dpra_stock_sdk)

include(CTest)
if(BUILD_TESTING)
  add_executable(dpra_stock_client_test tests/client_test.cpp)
  target_link_libraries(dpra_stock_client_test PRIVATE dpra_stock_sdk)
  add_test(NAME dpra_stock_client_test COMMAND dpra_stock_client_test)
endif()
