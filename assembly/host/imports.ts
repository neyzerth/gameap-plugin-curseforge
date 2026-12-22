// Host function imports. Each is `(ptr: u32, size: u32) -> u64` and carries a
// protobuf message in and out, per the GameAP plugin ABI. The guest owns the
// request buffer; the host writes the response via the guest allocator and the
// guest frees it after decoding.

// eslint-disable @typescript-eslint/no-unused-vars

@external("gameap-log", "log")
export declare function host_log(ptr: u32, size: u32): u64;

@external("gameap-cache", "get")
export declare function host_cache_get(ptr: u32, size: u32): u64;

@external("gameap-cache", "set")
export declare function host_cache_set(ptr: u32, size: u32): u64;

@external("gameap-http", "fetch")
export declare function host_http_fetch(ptr: u32, size: u32): u64;

@external("gameap-storage", "get")
export declare function host_storage_get(ptr: u32, size: u32): u64;

@external("gameap-storage", "set")
export declare function host_storage_set(ptr: u32, size: u32): u64;

@external("gameap-storage", "delete")
export declare function host_storage_delete(ptr: u32, size: u32): u64;

@external("gameap-nodefs", "read_dir")
export declare function host_nodefs_read_dir(ptr: u32, size: u32): u64;

@external("gameap-nodefs", "mk_dir")
export declare function host_nodefs_mk_dir(ptr: u32, size: u32): u64;

@external("gameap-nodefs", "move")
export declare function host_nodefs_move(ptr: u32, size: u32): u64;

@external("gameap-nodefs", "upload")
export declare function host_nodefs_upload(ptr: u32, size: u32): u64;

@external("gameap-nodefs", "remove")
export declare function host_nodefs_remove(ptr: u32, size: u32): u64;

@external("gameap-nodefs", "download")
export declare function host_nodefs_download(ptr: u32, size: u32): u64;

@external("gameap-nodefs", "get_file_info")
export declare function host_nodefs_get_file_info(ptr: u32, size: u32): u64;

@external("gameap-servers", "get_server")
export declare function host_servers_get_server(ptr: u32, size: u32): u64;

@external("gameap-games", "get_game")
export declare function host_games_get_game(ptr: u32, size: u32): u64;

@external("gameap-nodes", "get_node")
export declare function host_nodes_get_node(ptr: u32, size: u32): u64;

@external("gameap-host", "get_grants")
export declare function host_host_get_grants(ptr: u32, size: u32): u64;

@external("gameap-host", "get_host_info")
export declare function host_host_get_host_info(ptr: u32, size: u32): u64;

@external("gameap-secrets", "get")
export declare function host_secrets_get(ptr: u32, size: u32): u64;

@external("gameap-secrets", "set")
export declare function host_secrets_set(ptr: u32, size: u32): u64;

@external("gameap-secrets", "delete")
export declare function host_secrets_delete(ptr: u32, size: u32): u64;

@external("gameap-secrets", "list_keys")
export declare function host_secrets_list_keys(ptr: u32, size: u32): u64;
