declare global {
  interface Window {
    __POWERED_BY_QIANKUN__?: boolean;
    __SANDBOX_PROBE_WINDOW__?: string;
    __SANDBOX_PROBE_LAZY_CHUNK__?: string;
    __SANDBOX_PROBE_DEFINE_PROPERTY__?: string;
  }
  var __SANDBOX_PROBE_GLOBAL_THIS__: string | undefined;
  var __SANDBOX_PROBE_SELF__: string | undefined;
}

export {};
