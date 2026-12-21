import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig(({ mode }) => {
  // 加载环境变量
  const env = loadEnv(mode, process.cwd(), '')

  return {
    plugins: [
      vue(),
      // 生产环境压缩 HTML
      mode === 'production' && {
        name: 'html-minify',
        transformIndexHtml(html) {
          return html.replace(/\s+/g, ' ').replace(/>\s+</g, '><')
        }
      }
    ].filter(Boolean),
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
        // 跨端共享模块：与小程序共用的纯函数放这里，避免双端重复维护
        '@shared': fileURLToPath(new URL('../shared', import.meta.url))
      }
    },
    server: {
      port: 5173,
      open: true,
      proxy: {
        '/api': {
          target: 'http://localhost:8080',
          changeOrigin: true
        },
        // WebSocket 代理（站内通知实时推送）
        '/ws': {
          target: 'http://localhost:8080',
          changeOrigin: true,
          ws: true
        },
        // OnlyOffice Document Server 反向代理（开发环境）
        // 生产环境由 nginx 的 location ^~ /onlyoffice/ 反代（见 nginx.conf）
        // serverUrl 配置为 /onlyoffice 时，前端加载 /onlyoffice/web-apps/.../api.js
        // 经此代理转发到本地 DS（默认 8082 端口），去掉 /onlyoffice 前缀
        '/onlyoffice': {
          target: 'http://localhost:8082',
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/onlyoffice/, '')
        }
      }
    },
    build: {
      // 输出目录
      outDir: 'dist',
      // 静态资源目录
      assetsDir: 'assets',
      // 生产环境压缩：移除 debugger 与日志类 console 调用
      minify: 'terser',
      terserOptions: {
        compress: {
          // P2 修复：原 drop_console: true 会把 console.error/warn 一并移除，
          // 与 websocket.js（"error 始终输出，便于线上排查"）、errorReporter.js、
          // stores/user.js 等处的关键错误日志意图矛盾，线上排障困难。
          // 改用 pure_funcs 仅移除日志类调用，保留 error/warn。
          drop_console: false,
          pure_funcs: ['console.log', 'console.info', 'console.debug'],
          drop_debugger: mode === 'production'
        }
      },
      // 生产环境不生成 sourcemap，减小包体积
      sourcemap: mode !== 'production',
      // chunk 大小警告阈值（KB）
      chunkSizeWarningLimit: 1000,
      rollupOptions: {
        output: {
          // 入口文件名
          entryFileNames: 'assets/[name]-[hash].js',
          // 代码分割后的文件名
          chunkFileNames: 'assets/[name]-[hash].js',
          // 静态资源文件名
          assetFileNames: 'assets/[name]-[hash].[ext]',
          // 手动代码分割，将第三方依赖单独打包
          // 注意：vite 8（rolldown）仅支持函数形式的 manualChunks，
          // 对象形式会报 "manualChunks is not a function"
          manualChunks(id) {
            if (!id.includes('node_modules')) return undefined
            // Vue 核心库（含 @vue 运行时）
            if (/[\\/]node_modules[\\/](vue|@vue|vue-router|pinia)[\\/]/.test(id)) return 'vue-vendor'
            // Element Plus UI 库
            if (/[\\/]node_modules[\\/](element-plus|@element-plus)[\\/]/.test(id)) return 'element-vendor'
            // 图表库
            if (/[\\/]node_modules[\\/]echarts[\\/]/.test(id)) return 'echarts-vendor'
            // 工具库
            if (/[\\/]node_modules[\\/](axios|dayjs)[\\/]/.test(id)) return 'utils-vendor'
            return undefined
          }
        }
      }
    },
    // 依赖预构建优化
    optimizeDeps: {
      include: [
        'vue',
        'vue-router',
        'pinia',
        'axios',
        'dayjs',
        'element-plus',
        '@element-plus/icons-vue',
        'echarts',
        'sockjs-client',
        'stompjs'
      ]
    }
  }
})
