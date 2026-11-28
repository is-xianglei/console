import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ui from '@nuxt/ui/vue-plugin'
import router from './routes'
// 本地 MiSans：按 unicode-range 分片加载，保留常规、中等和粗体字重。
import './assets/fonts/misans/MiSans-Regular.min.css'
import './assets/fonts/misans/MiSans-Medium.min.css'
import './assets/fonts/misans/MiSans-Bold.min.css'
// 本地 JetBrains Mono：真正的等宽字体，只服务 code / pre / kbd / samp。
import './assets/fonts/jetbrains-mono/JetBrainsMono.min.css'
// 使用本地构建依赖，兼容现有的 `icon icon-*` 类名。
import 'lucide-static/font/lucide.css'
// xyflow 默认主题（全部在 @layer xyflow 里，项目样式天然优先），颜色映射见 xyflow-theme.css。
import '@xyflow/vue/style.css'
import './assets/styles/index.css'
import './assets/styles/xyflow-theme.css'
import App from './App.vue'

const app = createApp(App)

app.use(createPinia()).use(router).use(ui).mount('#app')
