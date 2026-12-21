<template>
  <!-- 用错误边界包裹路由出口，捕获组件渲染错误避免整页白屏 -->
  <ErrorBoundary>
    <router-view />
  </ErrorBoundary>
</template>

<script setup>
import { onMounted } from 'vue'
import { useSystemConfigStore } from '@/stores/systemConfig'
// 全局错误边界组件（捕获路由组件渲染错误）
import ErrorBoundary from '@/components/ErrorBoundary.vue'
// 主题切换：亮色/暗色/跟随系统（应用启动时初始化，读取本地偏好并应用）
import { useTheme } from '@/composables/useTheme'

const systemConfigStore = useSystemConfigStore()
const { initTheme } = useTheme()

// 应用启动时加载系统配置、初始化主题，应用主题色和系统名称
onMounted(() => {
  // 主题尽早初始化，读取 localStorage 偏好并应用到 <html data-theme>
  initTheme()
  systemConfigStore.loadConfig().catch(err => {
    console.warn('[App] 系统配置加载失败，使用默认值:', err.message)
  })
})
</script>
