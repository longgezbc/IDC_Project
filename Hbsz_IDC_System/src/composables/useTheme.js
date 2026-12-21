/**
 * 主题切换 composable（亮色 / 暗色 / 跟随系统）
 *
 * 设计目标：为 IDC 后台提供完整暗色模式支持，复用现有 CSS 变量体系——
 * global.css 在 [data-theme="dark"] 下重新定义所有设计 Token，整站自动切换；
 * Element Plus 组件通过覆盖 --el-* 变量适配暗色。
 *
 * 单例模式：state 与监听器挂在模块级，多处调用 useTheme() 共享同一份状态，
 * 避免重复创建 ref / watch / MediaQuery 监听。
 *
 * 持久化：用户偏好存 localStorage（hbsz:theme），'auto' 模式跟随系统
 * prefers-color-scheme，并在系统主题变化时实时切换。
 *
 * 无障碍：尊重 prefers-reduced-motion（主题切换无过渡闪烁，由 CSS 过渡平滑处理）。
 */
import { ref } from 'vue'

const STORAGE_KEY = 'hbsz:theme'
/** 主题模式：light 亮色 / dark 暗色 / auto 跟随系统 */
const themeMode = ref('light')
/** 实际生效的主题（auto 解析后的 light/dark） */
const effectiveTheme = ref('light')
let mediaQuery = null
let initialized = false

/**
 * 将模式解析为实际主题并应用到 <html data-theme>
 * @param {string} mode light/dark/auto
 */
function applyTheme(mode) {
  let actual = mode
  if (mode === 'auto') {
    actual = mediaQuery?.matches ? 'dark' : 'light'
  }
  effectiveTheme.value = actual
  document.documentElement.dataset.theme = actual
}

/**
 * 初始化主题：读取本地偏好、建立系统主题监听。
 * 应在应用启动时（App.vue onMounted）调用一次。
 */
function initTheme() {
  if (initialized) return
  initialized = true
  const saved = localStorage.getItem(STORAGE_KEY)
  themeMode.value = saved || 'light'
  mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
  applyTheme(themeMode.value)
  // 系统主题变化时，若用户选 auto 则实时跟随
  mediaQuery.addEventListener('change', (e) => {
    if (themeMode.value === 'auto') {
      effectiveTheme.value = e.matches ? 'dark' : 'light'
      document.documentElement.dataset.theme = effectiveTheme.value
    }
  })
}

/**
 * 设置主题模式并持久化
 * @param {string} mode light/dark/auto
 */
function setThemeMode(mode) {
  themeMode.value = mode
  localStorage.setItem(STORAGE_KEY, mode)
  applyTheme(mode)
}

/**
 * 在亮暗间快速切换（供命令面板等单点切换场景）
 */
function toggleTheme() {
  const next = effectiveTheme.value === 'dark' ? 'light' : 'dark'
  setThemeMode(next)
}

export function useTheme() {
  return {
    themeMode,
    effectiveTheme,
    initTheme,
    setThemeMode,
    toggleTheme
  }
}
