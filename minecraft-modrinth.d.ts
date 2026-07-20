declare namespace __AdaptedExports {
  /** Exported memory */
  export const memory: WebAssembly.Memory;
  /**
   * assembly/index/plugin_service_api_version
   * @returns `u64`
   */
  export function plugin_service_api_version(): bigint;
  /**
   * assembly/index/plugin_service_get_info
   * @param _ptr `u32`
   * @param _size `u32`
   * @returns `u64`
   */
  export function plugin_service_get_info(_ptr: number, _size: number): bigint;
  /**
   * assembly/index/plugin_service_initialize
   * @param _ptr `u32`
   * @param _size `u32`
   * @returns `u64`
   */
  export function plugin_service_initialize(_ptr: number, _size: number): bigint;
  /**
   * assembly/index/plugin_service_shutdown
   * @param _ptr `u32`
   * @param _size `u32`
   * @returns `u64`
   */
  export function plugin_service_shutdown(_ptr: number, _size: number): bigint;
  /**
   * assembly/index/plugin_service_get_subscribed_events
   * @param _ptr `u32`
   * @param _size `u32`
   * @returns `u64`
   */
  export function plugin_service_get_subscribed_events(_ptr: number, _size: number): bigint;
  /**
   * assembly/index/plugin_service_get_http_routes
   * @param _ptr `u32`
   * @param _size `u32`
   * @returns `u64`
   */
  export function plugin_service_get_http_routes(_ptr: number, _size: number): bigint;
  /**
   * assembly/index/plugin_service_get_server_abilities
   * @param _ptr `u32`
   * @param _size `u32`
   * @returns `u64`
   */
  export function plugin_service_get_server_abilities(_ptr: number, _size: number): bigint;
  /**
   * assembly/index/plugin_service_get_frontend_bundle
   * @param _ptr `u32`
   * @param _size `u32`
   * @returns `u64`
   */
  export function plugin_service_get_frontend_bundle(_ptr: number, _size: number): bigint;
  /**
   * assembly/index/plugin_service_handle_event
   * @param ptr `u32`
   * @param size `u32`
   * @returns `u64`
   */
  export function plugin_service_handle_event(ptr: number, size: number): bigint;
  /**
   * assembly/index/plugin_service_handle_http_request
   * @param ptr `u32`
   * @param size `u32`
   * @returns `u64`
   */
  export function plugin_service_handle_http_request(ptr: number, size: number): bigint;
  /**
   * assembly/abi/allocator/malloc
   * @param size `u32`
   * @returns `u32`
   */
  export function malloc(size: number): number;
  /**
   * assembly/abi/allocator/free
   * @param ptr `u32`
   */
  export function free(ptr: number): void;
}
/** Instantiates the compiled WebAssembly module with the given imports. */
export declare function instantiate(module: WebAssembly.Module, imports: {
  env: unknown,
  "gameap-storage": unknown,
  "gameap-servers": unknown,
  "gameap-games": unknown,
  "gameap-nodes": unknown,
  "gameap-nodefs": unknown,
  "gameap-cache": unknown,
  "gameap-http": unknown,
  wasi_snapshot_preview1: unknown,
}): Promise<typeof __AdaptedExports>;
