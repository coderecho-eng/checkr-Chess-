cmake_minimum_required(VERSION 3.16)
project(Tench LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

add_executable(tench src/tench.cpp)
if(MSVC)
  target_compile_options(tench PRIVATE /W4 /permissive-)
else()
  target_compile_options(tench PRIVATE -Wall -Wextra -Wpedantic)
endif()

enable_testing()
add_test(NAME tench-selftest COMMAND tench --selftest)
