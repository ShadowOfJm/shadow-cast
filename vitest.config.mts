import { defineConfig } from 'vitest/config';

/**
 * vitest 配置。
 *
 * `environment: 'node'`：本仓库只测纯函数（`src/lib/` 与 `src/lib/photoPath.ts`），
 * 不测 RN 组件，所以不需要 jsdom / react-native 环境，也就不引入
 * jest-expo / react-test-renderer / @testing-library 那一整套。
 *
 * `pool: 'threads'`：默认的 `forks` 池会为每个测试文件 `child_process.fork`
 * 一个子进程，在禁止 spawn 的受限环境（沙箱、部分 CI 容器）里直接
 * `spawn EPERM` 起不来，整套测试变成 0 个用例 + 1 个 error。
 * `threads` 池走 `worker_threads`，不创建进程，跑起来还更快。
 *
 * 不开 `globals: true`：开了就得往 tsconfig 的 `types` 里塞 vitest 的全局声明，
 * 而 tsconfig 是从 expo 基线 extends 来的、没有 types 字段。测试文件里
 * 显式 `import { describe, it, expect } from 'vitest'` 更省事，也更好读。
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
    pool: 'threads',
  },
});
