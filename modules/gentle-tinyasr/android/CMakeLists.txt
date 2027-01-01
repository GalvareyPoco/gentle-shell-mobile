cmake_minimum_required(VERSION 3.22.1)
project(gentle_tinyasr C)

if(ANDROID_ABI STREQUAL "arm64-v8a")
  set(RUST_TARGET aarch64-linux-android)
elseif(ANDROID_ABI STREQUAL "x86_64")
  set(RUST_TARGET x86_64-linux-android)
else()
  message(FATAL_ERROR "gentle-tinyasr has no library for ${ANDROID_ABI}")
endif()

set(RUST_LIBRARY ${CMAKE_SOURCE_DIR}/../rust/target/${RUST_TARGET}/release/libgentle_tinyasr.a)
if(NOT EXISTS ${RUST_LIBRARY})
  message(FATAL_ERROR "Missing ${RUST_LIBRARY}: run pnpm rust:android from the repository root")
endif()

add_library(rust_tinyasr STATIC IMPORTED)
set_target_properties(rust_tinyasr PROPERTIES IMPORTED_LOCATION ${RUST_LIBRARY})

add_library(gentle-tinyasr SHARED src/main/c/gentle_tinyasr_jni.c)
target_include_directories(gentle-tinyasr PRIVATE ../ios)
target_compile_options(gentle-tinyasr PRIVATE -O2 -Wall -Wextra -Werror -fvisibility=hidden)
target_link_options(gentle-tinyasr PRIVATE -Wl,-z,max-page-size=16384 -Wl,--exclude-libs,ALL -Wl,--gc-sections)
target_link_libraries(gentle-tinyasr PRIVATE rust_tinyasr log dl m)
