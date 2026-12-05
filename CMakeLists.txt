# GrappleMap build: the wasm editor and the few native tools it and the tests need. Two presets
# (see CMakePresets.json):
#
#   native      command-line tools: grapplemap-indexer (writes GrappleMap.txt.index next to the
#               database, which the web library preloads), grapplemap-tojson (JSON v1, used by the
#               round-trip and parity tests) and grapplemap-resave (load -> save, round-trip test)
#   emscripten  the web library libgrapplemap.{js,wasm,data} for the editor; it preloads
#               GrappleMap.txt and GrappleMap.txt.index, so build the native preset first
#
#   cmake --preset native     && cmake --build --preset native
#   cmake --preset emscripten && cmake --build --preset emscripten
#
# The native tools only need a C++17 compiler and Boost (headers + program_options).
#
# Cache variables:
#   GLM_INCLUDE_DIR  (emscripten) dir containing glm/: an isolated copy of the glm headers
#                    (e.g. /opt/em-inc with /opt/em-inc/glm), never /usr/include itself, or emcc
#                    picks up the host's libc/boost headers.
#   GM_DB            the database (default: GrappleMap.txt at the repo root)
#   GM_WARNINGS      -Wall -Wextra -pedantic (default ON)

cmake_minimum_required(VERSION 3.24)
project(GrappleMap LANGUAGES CXX)

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

if(NOT CMAKE_BUILD_TYPE AND NOT CMAKE_CONFIGURATION_TYPES)
	set(CMAKE_BUILD_TYPE Release CACHE STRING "Build type" FORCE)
endif()
# Release is -O3 -DNDEBUG for both g++ and em++ (the flags the SCons build used).
set(CMAKE_CXX_FLAGS_RELEASE "-O3 -DNDEBUG")

option(GM_WARNINGS "Build with -Wall -Wextra -pedantic" ON)

set(GM_DB "${CMAKE_SOURCE_DIR}/GrappleMap.txt" CACHE FILEPATH "GrappleMap database")
set(GM_DB_INDEX "${GM_DB}.index")

set(SRC "${CMAKE_SOURCE_DIR}/src")

if(EMSCRIPTEN)
	# ── web library ────────────────────────────────────────────────────────────────────────
	set(GLM_INCLUDE_DIR "" CACHE PATH "Directory containing glm/ (isolated copy for emcc)")

	if(NOT EXISTS "${GM_DB_INDEX}")
		message(FATAL_ERROR
			"${GM_DB_INDEX} does not exist. Build the native preset first: it runs "
			"grapplemap-indexer, and the web library preloads the index.")
	endif()

	# USE_BOOST_HEADERS also matters when compiling (it puts the port's headers on the include
	# path); the rest are link-time settings, which em++ warns about at compile time.
	set(GM_EM_COMPILE_FLAGS -sUSE_BOOST_HEADERS=1)
	set(GM_EM_LINK_FLAGS
		-sTOTAL_MEMORY=134217728 -sUSE_BOOST_HEADERS=1 -sALLOW_MEMORY_GROWTH=1
		-sUSE_WEBGL2=1 -sFULL_ES3=1 -sUSE_GLFW=3)

	# In the link order the SCons build used (so the .wasm came out byte-identical when this build
	# replaced it).
	set(GM_WEB_SOURCES
		web_db_loader.cpp editor_canvas.cpp cursor_canvas.cpp graph.cpp graph_util.cpp
		positions.cpp viables.cpp persistence.cpp md5.cpp paths.cpp playback.cpp icosphere.cpp
		editor.cpp metadata.cpp rendering.cpp playerdrawer.cpp js_conversions.cpp)
	list(TRANSFORM GM_WEB_SOURCES PREPEND "${SRC}/")
	add_executable(libgrapplemap ${GM_WEB_SOURCES})
	set_target_properties(libgrapplemap PROPERTIES
		OUTPUT_NAME libgrapplemap
		SUFFIX .js
		LINK_DEPENDS "${GM_DB};${GM_DB_INDEX};${SRC}/triangle.vertexshader;${SRC}/triangle.fragmentshader")
	if(GLM_INCLUDE_DIR)
		target_include_directories(libgrapplemap PRIVATE "${GLM_INCLUDE_DIR}")
	endif()
	if(GM_WARNINGS)
		target_compile_options(libgrapplemap PRIVATE
			-Wall -Wextra -pedantic -Wno-dollar-in-identifier-extension -Wno-vla-extension
			# EM_ASM({ ... }) without arguments
			-Wno-variadic-macro-arguments-omitted)
	endif()
	target_compile_options(libgrapplemap PRIVATE ${GM_EM_COMPILE_FLAGS})
	target_link_options(libgrapplemap PRIVATE
		${GM_EM_LINK_FLAGS}
		--bind
		"SHELL:--preload-file ${SRC}/triangle.vertexshader@triangle.vertexshader"
		"SHELL:--preload-file ${SRC}/triangle.fragmentshader@triangle.fragmentshader"
		"SHELL:--preload-file ${GM_DB}@GrappleMap.txt"
		"SHELL:--preload-file ${GM_DB_INDEX}@GrappleMap.txt.index")
	return()
endif()

# ── native tools ───────────────────────────────────────────────────────────────────────────
find_package(Boost REQUIRED CONFIG COMPONENTS program_options)

# The database code only (no rendering, no editor): all the tools need.
set(GM_TOOL_CORE_SOURCES
	graph.cpp graph_util.cpp positions.cpp persistence.cpp paths.cpp metadata.cpp md5.cpp)
list(TRANSFORM GM_TOOL_CORE_SOURCES PREPEND "${SRC}/")

add_library(gm_core OBJECT ${GM_TOOL_CORE_SOURCES})
target_link_libraries(gm_core PUBLIC Boost::headers)
if(GM_WARNINGS)
	target_compile_options(gm_core PUBLIC -Wall -Wextra -pedantic -Wno-missing-field-initializers)
endif()

foreach(tool indexer tojson resave)
	add_executable(grapplemap-${tool} ${SRC}/${tool}.cpp)
	target_link_libraries(grapplemap-${tool} PRIVATE gm_core Boost::program_options)
endforeach()

# GrappleMap.txt.index lives next to the database (the tools and the web library load it
# from there).
add_custom_command(
	OUTPUT "${GM_DB_INDEX}"
	COMMAND grapplemap-indexer "${GM_DB}"
	DEPENDS "${GM_DB}" grapplemap-indexer
	COMMENT "Indexing ${GM_DB}"
	VERBATIM)
add_custom_target(index ALL DEPENDS "${GM_DB_INDEX}")
