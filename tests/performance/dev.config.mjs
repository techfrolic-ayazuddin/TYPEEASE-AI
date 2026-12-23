import base from "../../electron.vite.config.ts";

process.env.PERF_DEV = "1";
process.env.PERF_SECONDS = "2";
process.env.PERF_START = String(Date.now());
base.main.plugins.push({
  name: "development-sampler",
  enforce: "pre",
  transform(code, id) {
    if (id.replaceAll("\\", "/").endsWith("/src/main/index.ts"))
      return 'import "../../tests/performance/desktop.cjs";\n' + code;
  },
});
export default base;
