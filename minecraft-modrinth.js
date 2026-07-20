export async function instantiate(module, imports = {}) {
  const __module0 = imports["gameap-storage"];
  const __module1 = imports["gameap-servers"];
  const __module2 = imports["gameap-games"];
  const __module3 = imports["gameap-nodes"];
  const __module4 = imports["gameap-nodefs"];
  const __module5 = imports["gameap-cache"];
  const __module6 = imports["gameap-http"];
  const __module7 = imports.wasi_snapshot_preview1;
  const adaptedImports = {
    env: Object.setPrototypeOf({
      abort(message, fileName, lineNumber, columnNumber) {
        // ~lib/builtins/abort(~lib/string/String | null?, ~lib/string/String | null?, u32?, u32?) => void
        message = __liftString(message >>> 0);
        fileName = __liftString(fileName >>> 0);
        lineNumber = lineNumber >>> 0;
        columnNumber = columnNumber >>> 0;
        (() => {
          // @external.js
          throw Error(`${message} in ${fileName}:${lineNumber}:${columnNumber}`);
        })();
      },
    }, Object.assign(Object.create(globalThis), imports.env || {})),
    "gameap-storage": Object.setPrototypeOf({
      delete(ptr, size) {
        // assembly/host/imports/host_storage_delete(u32, u32) => u64
        ptr = ptr >>> 0;
        size = size >>> 0;
        return __module0.delete(ptr, size) || 0n;
      },
      get(ptr, size) {
        // assembly/host/imports/host_storage_get(u32, u32) => u64
        ptr = ptr >>> 0;
        size = size >>> 0;
        return __module0.get(ptr, size) || 0n;
      },
      set(ptr, size) {
        // assembly/host/imports/host_storage_set(u32, u32) => u64
        ptr = ptr >>> 0;
        size = size >>> 0;
        return __module0.set(ptr, size) || 0n;
      },
    }, __module0),
    "gameap-servers": Object.setPrototypeOf({
      get_server(ptr, size) {
        // assembly/host/imports/host_servers_get_server(u32, u32) => u64
        ptr = ptr >>> 0;
        size = size >>> 0;
        return __module1.get_server(ptr, size) || 0n;
      },
    }, __module1),
    "gameap-games": Object.setPrototypeOf({
      get_game(ptr, size) {
        // assembly/host/imports/host_games_get_game(u32, u32) => u64
        ptr = ptr >>> 0;
        size = size >>> 0;
        return __module2.get_game(ptr, size) || 0n;
      },
    }, __module2),
    "gameap-nodes": Object.setPrototypeOf({
      get_node(ptr, size) {
        // assembly/host/imports/host_nodes_get_node(u32, u32) => u64
        ptr = ptr >>> 0;
        size = size >>> 0;
        return __module3.get_node(ptr, size) || 0n;
      },
    }, __module3),
    "gameap-nodefs": Object.setPrototypeOf({
      get_file_info(ptr, size) {
        // assembly/host/imports/host_nodefs_get_file_info(u32, u32) => u64
        ptr = ptr >>> 0;
        size = size >>> 0;
        return __module4.get_file_info(ptr, size) || 0n;
      },
      read_dir(ptr, size) {
        // assembly/host/imports/host_nodefs_read_dir(u32, u32) => u64
        ptr = ptr >>> 0;
        size = size >>> 0;
        return __module4.read_dir(ptr, size) || 0n;
      },
      download(ptr, size) {
        // assembly/host/imports/host_nodefs_download(u32, u32) => u64
        ptr = ptr >>> 0;
        size = size >>> 0;
        return __module4.download(ptr, size) || 0n;
      },
      mk_dir(ptr, size) {
        // assembly/host/imports/host_nodefs_mk_dir(u32, u32) => u64
        ptr = ptr >>> 0;
        size = size >>> 0;
        return __module4.mk_dir(ptr, size) || 0n;
      },
      remove(ptr, size) {
        // assembly/host/imports/host_nodefs_remove(u32, u32) => u64
        ptr = ptr >>> 0;
        size = size >>> 0;
        return __module4.remove(ptr, size) || 0n;
      },
      upload(ptr, size) {
        // assembly/host/imports/host_nodefs_upload(u32, u32) => u64
        ptr = ptr >>> 0;
        size = size >>> 0;
        return __module4.upload(ptr, size) || 0n;
      },
      move(ptr, size) {
        // assembly/host/imports/host_nodefs_move(u32, u32) => u64
        ptr = ptr >>> 0;
        size = size >>> 0;
        return __module4.move(ptr, size) || 0n;
      },
    }, __module4),
    "gameap-cache": Object.setPrototypeOf({
      get(ptr, size) {
        // assembly/host/imports/host_cache_get(u32, u32) => u64
        ptr = ptr >>> 0;
        size = size >>> 0;
        return __module5.get(ptr, size) || 0n;
      },
      set(ptr, size) {
        // assembly/host/imports/host_cache_set(u32, u32) => u64
        ptr = ptr >>> 0;
        size = size >>> 0;
        return __module5.set(ptr, size) || 0n;
      },
    }, __module5),
    "gameap-http": Object.setPrototypeOf({
      fetch(ptr, size) {
        // assembly/host/imports/host_http_fetch(u32, u32) => u64
        ptr = ptr >>> 0;
        size = size >>> 0;
        return __module6.fetch(ptr, size) || 0n;
      },
    }, __module6),
    wasi_snapshot_preview1: Object.setPrototypeOf({
      clock_time_get(id, precision, resultPtr) {
        // assembly/core/budget/clock_time_get(u32, u64, usize) => u32
        id = id >>> 0;
        precision = BigInt.asUintN(64, precision);
        resultPtr = resultPtr >>> 0;
        return __module7.clock_time_get(id, precision, resultPtr);
      },
    }, __module7),
  };
  const { exports } = await WebAssembly.instantiate(module, adaptedImports);
  const memory = exports.memory || imports.env.memory;
  const adaptedExports = Object.setPrototypeOf({
    plugin_service_api_version() {
      // assembly/index/plugin_service_api_version() => u64
      return BigInt.asUintN(64, exports.plugin_service_api_version());
    },
    plugin_service_get_info(_ptr, _size) {
      // assembly/index/plugin_service_get_info(u32, u32) => u64
      return BigInt.asUintN(64, exports.plugin_service_get_info(_ptr, _size));
    },
    plugin_service_initialize(_ptr, _size) {
      // assembly/index/plugin_service_initialize(u32, u32) => u64
      return BigInt.asUintN(64, exports.plugin_service_initialize(_ptr, _size));
    },
    plugin_service_shutdown(_ptr, _size) {
      // assembly/index/plugin_service_shutdown(u32, u32) => u64
      return BigInt.asUintN(64, exports.plugin_service_shutdown(_ptr, _size));
    },
    plugin_service_get_subscribed_events(_ptr, _size) {
      // assembly/index/plugin_service_get_subscribed_events(u32, u32) => u64
      return BigInt.asUintN(64, exports.plugin_service_get_subscribed_events(_ptr, _size));
    },
    plugin_service_get_http_routes(_ptr, _size) {
      // assembly/index/plugin_service_get_http_routes(u32, u32) => u64
      return BigInt.asUintN(64, exports.plugin_service_get_http_routes(_ptr, _size));
    },
    plugin_service_get_server_abilities(_ptr, _size) {
      // assembly/index/plugin_service_get_server_abilities(u32, u32) => u64
      return BigInt.asUintN(64, exports.plugin_service_get_server_abilities(_ptr, _size));
    },
    plugin_service_get_frontend_bundle(_ptr, _size) {
      // assembly/index/plugin_service_get_frontend_bundle(u32, u32) => u64
      return BigInt.asUintN(64, exports.plugin_service_get_frontend_bundle(_ptr, _size));
    },
    plugin_service_handle_event(ptr, size) {
      // assembly/index/plugin_service_handle_event(u32, u32) => u64
      return BigInt.asUintN(64, exports.plugin_service_handle_event(ptr, size));
    },
    plugin_service_handle_http_request(ptr, size) {
      // assembly/index/plugin_service_handle_http_request(u32, u32) => u64
      return BigInt.asUintN(64, exports.plugin_service_handle_http_request(ptr, size));
    },
    malloc(size) {
      // assembly/abi/allocator/malloc(u32) => u32
      return exports.malloc(size) >>> 0;
    },
  }, exports);
  function __liftString(pointer) {
    if (!pointer) return null;
    const
      end = pointer + new Uint32Array(memory.buffer)[pointer - 4 >>> 2] >>> 1,
      memoryU16 = new Uint16Array(memory.buffer);
    let
      start = pointer >>> 1,
      string = "";
    while (end - start > 1024) string += String.fromCharCode(...memoryU16.subarray(start, start += 1024));
    return string + String.fromCharCode(...memoryU16.subarray(start, end));
  }
  return adaptedExports;
}
