cmake_minimum_required(VERSION 3.16)
project(dpra_market VERSION 0.1.0 LANGUAGES CXX)

option(DPRA_MARKET_WITH_CURL "Send requests with libcurl (otherwise pass your own transport)" ON)
if(CMAKE_SOURCE_DIR STREQUAL PROJECT_SOURCE_DIR)
  set(DPRA_MARKET_TOP_LEVEL ON)
else()
  set(DPRA_MARKET_TOP_LEVEL OFF)
endif()
option(DPRA_MARKET_BUILD_EXAMPLES "Build the example bots" ${DPRA_MARKET_TOP_LEVEL})
option(DPRA_MARKET_BUILD_TESTS "Build the unit tests" ${DPRA_MARKET_TOP_LEVEL})

add_library(dpra_market
  src/bot.cpp
  src/client.cpp
  src/json.cpp
  src/quote.cpp
  src/types.cpp
)
add_library(dpra_market::dpra_market ALIAS dpra_market)
target_include_directories(dpra_market PUBLIC
  $<BUILD_INTERFACE:${CMAKE_CURRENT_SOURCE_DIR}/include>
  $<INSTALL_INTERFACE:include>
)
target_compile_features(dpra_market PUBLIC cxx_std_17)
if(MSVC)
  target_compile_options(dpra_market PRIVATE /W4)
else()
  target_compile_options(dpra_market PRIVATE -Wall -Wextra -Wpedantic)
endif()

if(DPRA_MARKET_WITH_CURL)
  find_package(CURL REQUIRED)
  target_sources(dpra_market PRIVATE src/curl_transport.cpp)
  target_link_libraries(dpra_market PUBLIC CURL::libcurl)
else()
  target_sources(dpra_market PRIVATE src/no_transport.cpp)
endif()

find_package(Threads REQUIRED)
target_link_libraries(dpra_market PUBLIC Threads::Threads)

if(DPRA_MARKET_BUILD_EXAMPLES)
  foreach(example market_report random_trader mean_reversion discord_news)
    add_executable(${example} examples/${example}.cpp)
    target_link_libraries(${example} PRIVATE dpra_market)
  endforeach()
endif()

if(DPRA_MARKET_BUILD_TESTS)
  enable_testing()
  add_executable(dpra_market_tests tests/tests.cpp)
  target_link_libraries(dpra_market_tests PRIVATE dpra_market)
  target_compile_definitions(dpra_market_tests PRIVATE DPRA_TESTDATA="${CMAKE_CURRENT_SOURCE_DIR}/../testdata/quotes.json")
  add_test(NAME dpra_market_tests COMMAND dpra_market_tests)
endif()

include(GNUInstallDirs)
install(TARGETS dpra_market)
install(DIRECTORY include/ DESTINATION ${CMAKE_INSTALL_INCLUDEDIR})
