/**
 * Vortex 渲染引擎：固定机位下的粒子龙卷风。
 *
 * 移植自 Originkit「Tornado」（React + three.js），算法与参数保持原样，只做了三处改动：
 * - 配置通过 getter 读取，每帧读一次，Vue 侧用 computed 提供；
 * - 去掉 any，补全类型；
 * - 「减少动画」下原版只画一帧空画布，这里改为画一帧入场完成后的静止画面（不含彗星）。
 *
 * 结构：线条沿收腰双曲面螺旋上升，光点附着在线条上闪烁，彗星沿线条飞行；
 * 彗星撞到光点时光点闪灭，并向四周推出一圈涟漪。
 */
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Line,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  MeshBasicMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  ReinhardToneMapping,
  Scene,
  Sprite,
  SpriteMaterial,
  Vector2,
  Vector3,
  WebGLRenderer,
  type Material,
} from 'three'

/** 引擎单位下的配置；由组件把 props 换算后传入。 */
export interface VortexConfig {
  floorRadius: number
  waistRadius: number
  crownRadius: number
  /** 收腰位置，从底部往上量，0..1。 */
  waistAt: number
  twist: number
  zoom: number
  /** 镜头平移，占画面宽 / 高的比例：正值把形体往右 / 往下移。只平移取景，透视不变。 */
  shiftX: number
  shiftY: number
  /** 旋转方向：1 向右，-1 向左。 */
  flowDir: 1 | -1
  flowSpeed: number
  lineCount: number
  lineColor: string
  lineGlow: number
  showDots: boolean
  dotCount: number
  dotSize: number
  dotColor: string
  dotGlow: number
  dotFlicker: number
  showComets: boolean
  cometCount: number
  cometSpeed: number
  cometColor: string
  cometGlow: number
  cometTail: number
  cometDelay: number
  collideForce: number
  hoverRepel: boolean
  repelRadius: number
  repelStrength: number
  /** false 时画面静止（减少动画）。 */
  running: boolean
}

export interface VortexApi {
  rebuild: () => void
  dispose: () => void
}

/* ============================================================ 常量 */

const TAU = Math.PI * 2

/** 屏幕像素 → 世界单位。600px 高度下画面纵向正好 10 个世界单位。 */
export const PX_PER_WORLD = 60

// 曲线采样数与每条线的分段数，只影响平滑度与内存。
const CURVE_SAMPLES = 1024
const STRAND_SEGMENTS = 400

/** 线条偏离理想路径的摆幅，占当地半径的比例。 */
const WOBBLE = 0.008
/** 线条两端淡出的长度占比，让形体自然消散而不是被截断。 */
const FADE_ZONE = 0.15

/** 形体高度（世界单位）。相机按它取景，所以容器高度决定龙卷风大小。 */
const FORM_HEIGHT = 10

/** 取景基准缩放。zoom 越大越近，与 FOV 方向相反，所以围绕它做镜像。 */
const BASE_ZOOM = 67
const fovForZoom = (zoom: number) => clamp(2 * BASE_ZOOM - zoom, 1, 175)

// 0..10 滑杆顶端对应的实际值。
export const LINE_GLOW_MAX = 1
export const DOT_GLOW_MAX = 4.2
export const COMET_SPEED_MAX = 0.15
export const COMET_GLOW_MAX = 1
export const DOT_SIZE_SCALE = 1000

// 涟漪：冲击把范围内的光点推开，每个光点再由弹簧拉回原位；位置和大小各一套弹簧。
const RIPPLE_RADIUS = 2
const RIPPLE_STRENGTH = 0.5
const RIPPLE_SPRING = 50
const RIPPLE_DAMPING = 9
const SCALE_SPRING = 65
const SCALE_DAMPING = 11
const SCALE_PEAK = 1.8

// 冲击波：以 WAVE_SPEED 向外扩散的环，推动的是线条而不是光点。
const WAVE_SPEED = 5
const WAVE_WIDTH = 1.2
const WAVE_DECAY = 0.8
const WAVE_LIFE = 2.5
const WAVE_STRENGTH = 0.04
const MAX_WAVES = 16

// 彗星飞行的区间及两端淡入淡出长度。向左转时从 HIGH 往 LOW 飞。
const RUN_LOW = 0.03
const RUN_HIGH = 0.95
const RUN_FADE = 0.1

// 彗星撞光点：判定距离、加速倍数与时长、闪光强度、消失与重生时间。
const HIT_RADIUS = 0.8
const HIT_BOOST = 1.6
const HIT_BOOST_TIME = 0.4
const HIT_FLASH = 6
const HIT_FADE = 0.6
const HIT_POP = 1.3
const HIT_RESPAWN = 8

/** 线条按 30Hz 重写顶点，流速这么慢，肉眼分不出和 60Hz 的区别。 */
const STRAND_HZ = 1 / 30

/** 各层依次入场（秒，从首帧算起）。 */
const ENTRANCE = {
  strandStart: 0,
  strandEnd: 2,
  dotStart: 1.2,
  dotEnd: 3,
  cometStart: 3,
  cometEnd: 5,
}

/** 悬停排斥强度 100% 对应的 NDC 位移。 */
const REPEL_MAX_NDC = 0.45

/* ============================================================ 数学 */

const clamp = (x: number, a: number, b: number) => Math.min(Math.max(x, a), b)

/** 入场缓动：起步快、尾巴长。 */
function ramp(now: number, from: number, to: number) {
  if (now <= from) return 0
  if (now >= to) return 1
  const t = (now - from) / (to - from)
  return 1 - (1 - t) * (1 - t) * (1 - t)
}

/**
 * 单调三次插值（Fritsch-Carlson）。
 *
 * 半径曲线在收腰处有个急拐，普通三次样条会在拐角两侧过冲，线条在颈部前后
 * 会先鼓出去再交叉；单调限制器就是为了防这个。
 */
function monotone(points: [number, number][]) {
  const n = points.length
  const slope: number[] = []
  for (let i = 0; i < n - 1; i++) {
    slope[i] = (points[i + 1][1] - points[i][1]) / (points[i + 1][0] - points[i][0])
  }
  const m: number[] = [slope[0]]
  for (let i = 1; i < n - 1; i++) {
    m[i] = slope[i - 1] * slope[i] <= 0 ? 0 : (slope[i - 1] + slope[i]) / 2
  }
  m[n - 1] = slope[n - 2]
  for (let i = 0; i < n - 1; i++) {
    if (Math.abs(slope[i]) < 1e-12) {
      m[i] = m[i + 1] = 0
      continue
    }
    const a = m[i] / slope[i]
    const b = m[i + 1] / slope[i]
    const s = a * a + b * b
    if (s > 9) {
      const k = 3 / Math.sqrt(s)
      m[i] = k * a * slope[i]
      m[i + 1] = k * b * slope[i]
    }
  }
  return (x: number) => {
    if (x <= points[0][0]) return points[0][1]
    if (x >= points[n - 1][0]) return points[n - 1][1]
    let i = 0
    while (i < n - 2 && points[i + 1][0] < x) i++
    const h = points[i + 1][0] - points[i][0]
    const t = (x - points[i][0]) / h
    const t2 = t * t
    const t3 = t2 * t
    return (
      (2 * t3 - 3 * t2 + 1) * points[i][1] +
      (t3 - 2 * t2 + t) * h * m[i] +
      (-2 * t3 + 3 * t2) * points[i + 1][1] +
      (t3 - t2) * h * m[i + 1]
    )
  }
}

/** 把曲线烘焙成查找表——每秒要被读上百万次。 */
function bake(fn: (x: number) => number) {
  const table = new Float32Array(CURVE_SAMPLES)
  for (let i = 0; i < CURVE_SAMPLES; i++) table[i] = fn(i / (CURVE_SAMPLES - 1))
  return table
}

function sample(table: Float32Array, t: number) {
  if (t <= 0) return table[0]
  const last = table.length - 1
  if (t >= 1) return table[last]
  const x = t * last
  const i = x | 0
  return table[i] + (table[i + 1] - table[i]) * (x - i)
}

/* ============================================================ 形体 */

type Shape = ReturnType<typeof makeShape>

/**
 * 龙卷风 = 沿线条长度的三条曲线：离轴多远、多高、转了多少。
 * 中间的半径控制点按收腰位置的比例摆放，收腰移到哪里形状都不会自相交。
 */
function makeShape(cfg: VortexConfig) {
  const w = clamp(cfg.waistAt, 0.08, 0.92)
  const floor = cfg.floorRadius
  const crown = cfg.crownRadius
  const turn = cfg.twist * TAU

  const radius = bake(
    monotone([
      [0, floor],
      [0.24 * w, floor * 0.667],
      [0.5 * w, floor * 0.3],
      [0.76 * w, floor * 0.08],
      [w, cfg.waistRadius],
      [w + 0.3 * (1 - w), crown * 0.2],
      [w + 0.6 * (1 - w), crown * 0.44],
      [1, crown],
    ]),
  )
  const height = bake(
    monotone([
      [0, 0],
      [0.1, 0.2],
      [0.2, 0.8],
      [0.35, 2],
      [0.5, FORM_HEIGHT * 0.38],
      [0.75, FORM_HEIGHT * 0.7],
      [1, FORM_HEIGHT],
    ]),
  )
  const angle = bake(
    monotone([
      [0, 0],
      [0.15, 0.15 * turn],
      [0.25, 0.25 * turn],
      [0.45, 0.55 * turn],
      [0.6, 0.7 * turn],
      [0.8, 0.88 * turn],
      [1, turn],
    ]),
  )

  return {
    /** 把线条上 s 处的点写入 out[at..at+2]。 */
    writePoint(
      out: Float32Array,
      at: number,
      s: number,
      lane: number,
      flow: number,
      wobble: number,
      phase: number,
      time: number,
    ) {
      const r = sample(radius, s)
      const y = sample(height, s)
      const a = sample(angle, s) + lane + flow
      // 摆幅按当地半径取比例：固定距离在底盘上看不出来，到收腰处又过于剧烈。
      const rr = r + Math.sin(s * 25 + phase + time * 0.3) * wobble * r
      out[at] = Math.cos(a) * rr
      out[at + 1] = y
      out[at + 2] = Math.sin(a) * rr
    },
    lane: (i: number, total: number) => (i / total) * TAU,
  }
}

/* ============================================================ 引擎 */

interface Strand {
  lane: number
  speed: number
  pulse: number
  wobblePhase: number
  from: number
  to: number
  bright: number
  offset: number
  pts: Float32Array
  cols: Float32Array
}

interface Dot {
  s: number
  lane: number
  strand: number
  pulse: number
  flickerRate: number
  bright: number
}

interface Comet {
  bright: number
  lane: number
  speed: number
  pulse: number
  wobblePhase: number
  base: number
  boost: number
  boostMul: number
  racing: boolean
  s: number
  idle: number
  idleFor: number
  trail: Float32Array
  trailCol: Float32Array
  geo: BufferGeometry
  line: Line
  head: Sprite
  headMat: SpriteMaterial
}

interface Wave {
  active: boolean
  x: number
  y: number
  z: number
  at: number
  /** 撞击力度，轻撞轻荡。 */
  amp: number
}

interface Disposable {
  dispose: () => void
}

/**
 * 引擎在组件挂载期间一直持有同一个 GL 上下文，每帧从 getter 读配置。
 *
 * - 速度、亮度、颜色等：循环里每帧读，下一帧生效，没有额外开销；
 * - 数量与形状：需要重新布置缓冲区，调用 rebuild()——在原上下文里重建，
 *   不重新开上下文（被释放过的 canvas 拿不到第二个上下文）。
 */
export function createVortex(
  canvas: HTMLCanvasElement,
  container: HTMLElement,
  readConfig: () => VortexConfig,
): VortexApi {
  let cfg = readConfig()

  /* ---------------------------------------- 渲染器，全程复用 */
  const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    powerPreference: 'high-performance',
  })
  renderer.setClearColor(0x000000, 0)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5))
  renderer.toneMapping = ReinhardToneMapping
  renderer.toneMappingExposure = 1.25

  const scene = new Scene()
  const camera = new PerspectiveCamera(fovForZoom(cfg.zoom), 1, 0.1, 500)
  const group = new Group()
  scene.add(group)

  /* ---------------------------------------- 悬停排斥
   * 所有材质共用一组 uniform，指针把整个形体当成一个场来推。编译时往 three
   * 自带材质里打补丁，而不是重写成自定义着色器。 */
  const repelUniforms = {
    uMouse: { value: new Vector2(0, 0) },
    uAspect: { value: 1 },
    uRadius: { value: 0.2 },
    uStrength: { value: 0 },
  }
  const withRepel = <T extends Material>(material: T): T => {
    material.onBeforeCompile = (shader) => {
      shader.uniforms.uMouse = repelUniforms.uMouse
      shader.uniforms.uAspect = repelUniforms.uAspect
      shader.uniforms.uRadius = repelUniforms.uRadius
      shader.uniforms.uStrength = repelUniforms.uStrength
      shader.vertexShader = shader.vertexShader
        .replace(
          'void main() {',
          `
          uniform vec2 uMouse;
          uniform float uAspect;
          uniform float uRadius;
          uniform float uStrength;
          void main() {
          `,
        )
        // 在裁剪空间里推，位移是固定的屏幕像素，与深度和旋转位置无关。
        .replace(
          '#include <fog_vertex>',
          `
          #include <fog_vertex>
          if (uStrength > 0.0 && uRadius > 0.0 && gl_Position.w > 0.0) {
            vec2 ndc = gl_Position.xy / gl_Position.w;
            vec2 off = ndc - uMouse;
            float dist = length(off * vec2(uAspect, 1.0));
            float f = uStrength * exp(-(dist * dist) / (2.0 * uRadius * uRadius));
            float m = length(off);
            if (m > 1e-4) {
              ndc += (off / m) * f;
              gl_Position.xy = ndc * gl_Position.w;
            }
          }
          `,
        )
    }
    return material
  }

  /* ---------------------------------------- 每次构建的状态 */
  let shape: Shape
  let disposables: Disposable[] = []
  const track = <T extends Disposable>(x: T): T => {
    disposables.push(x)
    return x
  }

  let strands: Strand[] = []
  let strandPos = new Float32Array(0)
  let strandCol = new Float32Array(0)
  let strandGeo: BufferGeometry | null = null

  let dotList: Dot[] = []
  let dotCount = 0
  let dotMesh: InstancedMesh | null = null
  let dotColors = new Float32Array(0)
  let dotHome = new Float32Array(0) // 流动给出的应在位置
  let dotShift = new Float32Array(0) // 涟漪推开的偏移
  let dotVel = new Float32Array(0)
  let dotScale = new Float32Array(0)
  let dotScaleVel = new Float32Array(0)
  let dotHitAt = new Float32Array(0)
  let dotFlash = new Float32Array(0)
  let dotAlive = new Float32Array(0)
  let rippleAwake = false

  let cometList: Comet[] = []

  let waves: Wave[] = []
  let wavesAwake = false

  const dummy = new Matrix4()
  const tint = {
    strand: new Color(),
    dot: new Color(),
    comet: new Color(),
  }
  // 上次解析的颜色字符串，没变就不重复解析。
  const lastColors = { line: '', dot: '', comet: '' }

  /** 同步配置里改过的颜色；彗星头有独立材质，一并重新着色。 */
  function syncColors() {
    if (cfg.lineColor !== lastColors.line) {
      tint.strand.set(cfg.lineColor)
      lastColors.line = cfg.lineColor
    }
    if (cfg.dotColor !== lastColors.dot) {
      tint.dot.set(cfg.dotColor)
      lastColors.dot = cfg.dotColor
    }
    if (cfg.cometColor !== lastColors.comet) {
      tint.comet.set(cfg.cometColor)
      lastColors.comet = cfg.cometColor
      for (const comet of cometList) {
        comet.headMat.color.setRGB(tint.comet.r * 1.2, tint.comet.g * 1.2, tint.comet.b * 1.2)
      }
    }
  }

  /** 画一个柔和的圆形光斑，给彗星头的 Sprite 用。 */
  function blob(size: number, stops: [number, string][]) {
    const c = document.createElement('canvas')
    c.width = c.height = size
    const ctx2d = c.getContext('2d')
    if (ctx2d) {
      const g = ctx2d.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2)
      for (const [at, color] of stops) g.addColorStop(at, color)
      ctx2d.fillStyle = g
      ctx2d.fillRect(0, 0, size, size)
    }
    return new CanvasTexture(c)
  }

  /* ---------------------------------------- 构建 */
  function build() {
    cfg = readConfig()

    for (let i = group.children.length - 1; i >= 0; i--) {
      group.remove(group.children[i])
    }
    for (const d of disposables) d.dispose()
    disposables = []

    shape = makeShape(cfg)
    camera.fov = fovForZoom(cfg.zoom)
    camera.updateProjectionMatrix()

    syncColors()

    /* -------------------------------- 线条 */
    const count = Math.max(3, Math.round(cfg.lineCount))
    const segs = STRAND_SEGMENTS - 1
    const verts = count * segs * 2
    strandPos = new Float32Array(verts * 3)
    strandCol = new Float32Array(verts * 3)
    const geo = track(new BufferGeometry())
    geo.setAttribute('position', new BufferAttribute(strandPos, 3).setUsage(DynamicDrawUsage))
    geo.setAttribute('color', new BufferAttribute(strandCol, 3).setUsage(DynamicDrawUsage))
    strandGeo = geo
    const strandMat = track(
      withRepel(
        new LineBasicMaterial({
          vertexColors: true,
          transparent: true,
          opacity: 0.5,
          blending: AdditiveBlending,
          depthWrite: false,
        }),
      ),
    )
    const strandLines = new LineSegments(geo, strandMat)
    strandLines.frustumCulled = false
    group.add(strandLines)

    strands = []
    for (let i = 0; i < count; i++) {
      // 每条线全高、同亮度；速度和相位的微小差异让它不像一张僵硬的网。
      strands.push({
        lane: shape.lane(i, count),
        speed: 0.95 + Math.random() * 0.1,
        pulse: Math.random() * TAU,
        wobblePhase: Math.random() * TAU,
        from: 0,
        to: 1,
        bright: 0.5,
        offset: i * segs * 2 * 3,
        pts: new Float32Array(STRAND_SEGMENTS * 3),
        cols: new Float32Array(STRAND_SEGMENTS * 3),
      })
    }

    /* -------------------------------- 光点 */
    dotCount = cfg.showDots ? Math.max(0, Math.round(cfg.dotCount)) : 0
    dotList = []
    for (let i = 0; i < dotCount; i++) {
      // 一半挤在线条中段，其余铺满几乎整条线。
      const s = Math.random() < 0.5 ? 0.2 + Math.random() * 0.4 : 0.05 + Math.random() * 0.9
      const strand = Math.floor(Math.random() * strands.length)
      dotList.push({
        s,
        lane: strands[strand].lane,
        strand,
        pulse: Math.random() * TAU,
        // 各自的闪烁频率，从缓慢呼吸到快速闪动。
        flickerRate: 0.15 + Math.random() * 4.5,
        bright: 0.04 + Math.random() ** 1.5 * 0.96,
      })
    }

    dotHome = new Float32Array(dotCount * 3)
    dotShift = new Float32Array(dotCount * 3)
    dotVel = new Float32Array(dotCount * 3)
    dotScale = new Float32Array(dotCount).fill(1)
    dotScaleVel = new Float32Array(dotCount)
    dotHitAt = new Float32Array(dotCount)
    dotFlash = new Float32Array(dotCount)
    dotAlive = new Float32Array(dotCount).fill(1)
    dotColors = new Float32Array(dotCount * 3)
    rippleAwake = false

    if (dotCount > 0) {
      const dotGeo = track(new PlaneGeometry(1, 1))
      const dotMat = track(
        withRepel(
          new MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.9,
            blending: AdditiveBlending,
            depthWrite: false,
          }),
        ),
      )
      const mesh = track(new InstancedMesh(dotGeo, dotMat, dotCount))
      mesh.instanceMatrix.setUsage(DynamicDrawUsage)
      mesh.instanceColor = new InstancedBufferAttribute(dotColors, 3)
      mesh.instanceColor.setUsage(DynamicDrawUsage)
      mesh.frustumCulled = false
      group.add(mesh)
      dotMesh = mesh
    } else {
      dotMesh = null
    }

    /* -------------------------------- 冲击波 */
    waves = []
    for (let i = 0; i < MAX_WAVES; i++) {
      waves.push({ active: false, x: 0, y: 0, z: 0, at: 0, amp: 1 })
    }
    wavesAwake = false

    /* -------------------------------- 彗星 */
    const cometTex = track(
      blob(32, [
        [0, 'rgba(255,255,255,0.9)'],
        [0.3, 'rgba(255,120,255,0.4)'],
        [0.7, 'rgba(200,50,200,0.08)'],
        [1, 'rgba(0,0,0,0)'],
      ]),
    )
    const cometTotal = cfg.showComets ? Math.max(0, Math.round(cfg.cometCount)) : 0
    const tailLen = Math.max(2, Math.round(cfg.cometTail))
    cometList = []
    for (let i = 0; i < cometTotal; i++) {
      const trail = new Float32Array(tailLen * 3)
      const trailCol = new Float32Array(tailLen * 3)
      const cometGeo = track(new BufferGeometry())
      cometGeo.setAttribute('position', new BufferAttribute(trail, 3).setUsage(DynamicDrawUsage))
      cometGeo.setAttribute('color', new BufferAttribute(trailCol, 3).setUsage(DynamicDrawUsage))
      const lineMat = track(
        withRepel(
          new LineBasicMaterial({
            vertexColors: true,
            transparent: true,
            opacity: 0.9,
            blending: AdditiveBlending,
            depthWrite: false,
          }),
        ),
      )
      const line = new Line(cometGeo, lineMat)
      line.frustumCulled = false

      const headMat = track(
        new SpriteMaterial({
          map: cometTex,
          transparent: true,
          opacity: 0,
          blending: AdditiveBlending,
          depthWrite: false,
          color: new Color(tint.comet.r * 1.2, tint.comet.g * 1.2, tint.comet.b * 1.2),
        }),
      )
      const head = new Sprite(headMat)
      head.scale.set(0.35, 0.35, 1)

      group.add(line)
      group.add(head)

      const home = strands[Math.floor(Math.random() * strands.length)]
      const speed = cfg.cometSpeed * (0.7 + Math.random() * 0.6)
      cometList.push({
        bright: 0.7 + Math.random() * 0.3,
        lane: home.lane,
        speed,
        pulse: home.speed,
        wobblePhase: home.wobblePhase,
        base: speed,
        boost: 0,
        boostMul: 1,
        racing: false,
        s: 0,
        idle: 0,
        // 首轮出发时间铺满一个 Delay，首轮和之后每一轮的节奏一致。
        idleFor: 0.4 + (i / cometTotal) * cfg.cometDelay,
        trail,
        trailCol,
        geo: cometGeo,
        line,
        head,
        headMat,
      })
    }

    born = 0
    heldFrame = false
    resize()
  }

  /* ---------------------------------------- 相机 */
  const distance = FORM_HEIGHT / 2 / Math.tan((BASE_ZOOM * Math.PI) / 180 / 2)
  const viewDir = new Vector3(3.4, -0.6, 10).normalize()
  const lookTarget = new Vector3(0, FORM_HEIGHT / 2, 0)
  camera.position.copy(lookTarget).addScaledVector(viewDir, distance)
  camera.lookAt(lookTarget)

  /* ---------------------------------------- 尺寸 */
  // 记下最近一次的尺寸，循环里换算排斥半径、镜头平移时不必每帧读布局（强制回流）。
  let viewWidth = 1
  let viewHeight = 1
  let appliedShift = { x: NaN, y: NaN }

  // 镜头平移用 setViewOffset（离轴投影）：等同于从一张更大的画面里裁一块，相机本身不转，形体不变形。
  // 它会顺带更新投影矩阵，之后改 fov 再调 updateProjectionMatrix 也会保留这个偏移。
  function applyShift() {
    appliedShift = { x: cfg.shiftX, y: cfg.shiftY }
    camera.setViewOffset(viewWidth, viewHeight, -cfg.shiftX * viewWidth, -cfg.shiftY * viewHeight, viewWidth, viewHeight)
  }

  function resize() {
    const w = container.clientWidth || 1
    const h = container.clientHeight || 1
    viewWidth = w
    viewHeight = h
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    applyShift()
    repelUniforms.uAspect.value = w / h
    repelUniforms.uRadius.value = clamp(cfg.repelRadius / (h / 2), 0.01, 3)
    if (!cfg.running) heldFrame = false
  }
  const observer = new ResizeObserver(resize)

  /* ---------------------------------------- 指针 */
  let repelTarget = 0
  const onPointerMove = (e: PointerEvent) => {
    const rect = container.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    repelUniforms.uMouse.value.set(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -(((e.clientY - rect.top) / rect.height) * 2 - 1),
    )
    repelTarget =
      cfg.hoverRepel && cfg.running ? clamp(cfg.repelStrength / 100, 0, 1) * REPEL_MAX_NDC : 0
  }
  const onPointerLeave = () => {
    repelTarget = 0
  }
  container.addEventListener('pointermove', onPointerMove)
  container.addEventListener('pointerleave', onPointerLeave)
  container.addEventListener('pointercancel', onPointerLeave)

  /* ---------------------------------------- 涟漪 */

  /** 从刚被撞的光点处发出一圈冲击波。 */
  function addWave(x: number, y: number, z: number, at: number, amp: number) {
    wavesAwake = true
    let slot = 0
    let oldest = Infinity
    for (let i = 0; i < MAX_WAVES; i++) {
      if (!waves[i].active) {
        slot = i
        break
      }
      if (waves[i].at < oldest) {
        oldest = waves[i].at
        slot = i
      }
    }
    waves[slot] = { active: true, x, y, z, at, amp }
  }

  /** 冲击环对某个线条顶点的推力，原地累加。 */
  function waveAt(x: number, y: number, z: number, now: number, out: Float32Array, at: number, radius: number) {
    let ox = 0
    let oy = 0
    let oz = 0
    let any = false
    for (let i = 0; i < MAX_WAVES; i++) {
      const w = waves[i]
      if (!w.active) continue
      const age = now - w.at
      if (age > WAVE_LIFE) {
        w.active = false
        continue
      }
      any = true
      const dx = x - w.x
      const dy = y - w.y
      const dz = z - w.z
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz)
      if (d < 0.001 || d > radius * 1.5) continue
      // 只有环壳推得动东西。
      const front = Math.abs(d - WAVE_SPEED * age)
      if (front > WAVE_WIDTH) continue
      const shell = Math.cos(((front / WAVE_WIDTH) * Math.PI) / 2)
      const fade = Math.exp(-age / WAVE_DECAY)
      const near = 1 / Math.max(d, 0.3)
      const push = RIPPLE_STRENGTH * w.amp * WAVE_STRENGTH * shell * fade * near
      ox += (dx / d) * push
      oy += (dy / d) * push
      oz += (dz / d) * push
    }
    if (!any) wavesAwake = false
    out[at] += ox
    out[at + 1] += oy
    out[at + 2] += oz
  }

  /** 光点被撞后推开周围的光点并让它们膨胀；force 为撞击力度 0..1。 */
  function burstAt(i: number, now: number, force: number) {
    rippleAwake = true
    const x = dotHome[i * 3]
    const y = dotHome[i * 3 + 1]
    const z = dotHome[i * 3 + 2]
    addWave(x, y, z, now, force)
    const radius = RIPPLE_RADIUS
    const maxSq = radius * radius
    for (let j = 0; j < dotCount; j++) {
      const dx = dotHome[j * 3] - x
      const dy = dotHome[j * 3 + 1] - y
      const dz = dotHome[j * 3 + 2] - z
      const sq = dx * dx + dy * dy + dz * dz
      if (sq > maxSq || sq < 1e-4) continue
      const d = Math.sqrt(sq)
      const f = 1 - d / radius
      const push = (RIPPLE_STRENGTH * force * f * f) / Math.max(d, 0.1)
      dotVel[j * 3] += dx * push
      dotVel[j * 3 + 1] += dy * push
      dotVel[j * 3 + 2] += dz * push
      const swell = 1 + (SCALE_PEAK - 1) * force * f * f
      if (swell > dotScale[j]) {
        dotScale[j] = swell
        dotScaleVel[j] = 0
      }
    }
  }

  /** 每个光点由各自的弹簧拉回流动给出的位置。 */
  function settle(dt: number) {
    let moving = false
    for (let i = 0; i < dotCount; i++) {
      const at = i * 3
      for (let k = 0; k < 3; k++) {
        const a = -RIPPLE_SPRING * dotShift[at + k] - RIPPLE_DAMPING * dotVel[at + k]
        dotVel[at + k] += a * dt
        dotShift[at + k] += dotVel[at + k] * dt
      }
      const restSq = dotShift[at] ** 2 + dotShift[at + 1] ** 2 + dotShift[at + 2] ** 2
      const velSq = dotVel[at] ** 2 + dotVel[at + 1] ** 2 + dotVel[at + 2] ** 2
      if (restSq < 1e-8 && velSq < 1e-8) {
        dotShift[at] = dotShift[at + 1] = dotShift[at + 2] = 0
        dotVel[at] = dotVel[at + 1] = dotVel[at + 2] = 0
      } else {
        moving = true
      }
      const sa = -SCALE_SPRING * (dotScale[i] - 1) - SCALE_DAMPING * dotScaleVel[i]
      dotScaleVel[i] += sa * dt
      dotScale[i] += dotScaleVel[i] * dt
      if (Math.abs(dotScale[i] - 1) < 0.001 && Math.abs(dotScaleVel[i]) < 0.001) {
        dotScale[i] = 1
        dotScaleVel[i] = 0
      } else {
        moving = true
      }
    }
    if (!moving) rippleAwake = false
  }

  /* ---------------------------------------- 循环 */
  let frame = 0
  let born = 0
  let flow = 0
  let strandClock = 0
  let heldFrame = false
  let tick = 0
  let lastTime = performance.now()

  function drawStrand(strand: Strand, now: number, entrance: number) {
    const spin = flow * strand.speed
    const bright = strand.bright * cfg.lineGlow
    const lift = 0.15 + bright * 1.5
    const alpha =
      Math.min(bright * 0.5 * (0.9 + 0.1 * Math.sin(now * 0.18 + strand.pulse)), 0.7) * Math.min(entrance * 3, 1)
    // 入场时线条沿自身长度生长。
    const reach = strand.from + entrance * (strand.to - strand.from)
    const tipFade = 0.15 * (strand.to - strand.from)
    const { pts, cols } = strand

    for (let i = 0; i < STRAND_SEGMENTS; i++) {
      const u = i / (STRAND_SEGMENTS - 1)
      const s = strand.from + u * (strand.to - strand.from)
      const at = i * 3
      shape.writePoint(pts, at, s, strand.lane, spin, WOBBLE, strand.wobblePhase, now)
      if (wavesAwake) {
        waveAt(pts[at], pts[at + 1], pts[at + 2], now, pts, at, RIPPLE_RADIUS)
      }
      // 两端渐隐，生长中的尖端渐显。
      let edge = 1
      if (u < FADE_ZONE) {
        const k = u / FADE_ZONE
        edge = k * k
      } else if (u > 1 - FADE_ZONE) {
        const k = (1 - u) / FADE_ZONE
        edge = k * k
      }
      let tip = 1
      if (s > reach) tip = 0
      else if (s > reach - tipFade) {
        tip = (reach - s) / tipFade
        tip *= tip
      }
      const v = edge * lift * tip * alpha
      cols[at] = tint.strand.r * v
      cols[at + 1] = tint.strand.g * v
      cols[at + 2] = tint.strand.b * v
    }

    // 每段两个顶点（线段列表），线条中间可以单独变暗。
    let w = strand.offset
    for (let i = 0; i < STRAND_SEGMENTS - 1; i++) {
      const a = i * 3
      const b = (i + 1) * 3
      strandPos[w] = pts[a]
      strandPos[w + 1] = pts[a + 1]
      strandPos[w + 2] = pts[a + 2]
      strandCol[w] = cols[a]
      strandCol[w + 1] = cols[a + 1]
      strandCol[w + 2] = cols[a + 2]
      w += 3
      strandPos[w] = pts[b]
      strandPos[w + 1] = pts[b + 1]
      strandPos[w + 2] = pts[b + 2]
      strandCol[w] = cols[b]
      strandCol[w + 1] = cols[b + 1]
      strandCol[w + 2] = cols[b + 2]
      w += 3
    }
  }

  function drawStrands(now: number, entrance: number) {
    if (!strandGeo) return
    for (const strand of strands) drawStrand(strand, now, entrance)
    ;(strandGeo.attributes.position as BufferAttribute).needsUpdate = true
    ;(strandGeo.attributes.color as BufferAttribute).needsUpdate = true
  }

  function retireComet(comet: Comet) {
    comet.racing = false
    comet.idle = 0
    comet.idleFor = cfg.cometDelay * (0.6 + Math.random() * 0.8)
    comet.trailCol.fill(0)
    ;(comet.geo.attributes.color as BufferAttribute).needsUpdate = true
    comet.headMat.opacity = 0
  }

  function driveComet(comet: Comet, now: number, dt: number, entrance: number) {
    const tailLen = comet.trail.length / 3

    if (!comet.racing) {
      comet.headMat.opacity = 0
      if (entrance < 0.3) return
      comet.idle += dt
      if (comet.idle > comet.idleFor) {
        comet.racing = true
        // 向左转时从顶部出发往下飞。
        comet.s = cfg.flowDir < 0 ? RUN_HIGH : RUN_LOW
        comet.base = cfg.cometSpeed * (0.7 + Math.random() * 0.6)
        comet.speed = comet.base
        comet.boost = 0
        comet.boostMul = 1
        const home = strands[Math.floor(Math.random() * strands.length)]
        comet.lane = home.lane
        comet.pulse = home.speed
        comet.wobblePhase = home.wobblePhase
      }
      return
    }

    if (comet.boost > 0) {
      comet.boost -= dt
      if (comet.boost <= 0) {
        comet.boost = 0
        comet.boostMul = 1
      } else {
        comet.boostMul = 1 + (HIT_BOOST - 1) * (comet.boost / HIT_BOOST_TIME)
      }
      comet.speed = comet.base * comet.boostMul
    }

    comet.s += dt * comet.speed * cfg.flowDir
    // 飞出远端即退役；哪端算远端取决于出发方向，两端都判会在第一帧就退役。
    if (cfg.flowDir < 0 ? comet.s < RUN_LOW : comet.s > RUN_HIGH) {
      retireComet(comet)
      return
    }

    const spin = flow * comet.pulse
    // 从出发端淡入、在远端淡出；两侧都要夹住，负值颜色会让彗星永远不可见。
    const ends = clamp((comet.s - RUN_LOW) / RUN_FADE, 0, 1) * clamp((RUN_HIGH - comet.s) / RUN_FADE, 0, 1)

    for (let i = 0; i < tailLen; i++) {
      // 尾巴拖在来路一侧，随方向翻转。
      const s = clamp(comet.s - i * 0.005 * cfg.flowDir, 0.005, 0.995)
      const at = i * 3
      shape.writePoint(comet.trail, at, s, comet.lane, spin, WOBBLE, comet.wobblePhase, now)
      const along = (1 - i / tailLen) ** 2
      const v = comet.bright * cfg.cometGlow * along * ends
      // 前几段更亮，形成彗核，而不是一条突然开始的线。
      const hot = entrance * (i < 3 ? 1.3 : 1)
      comet.trailCol[at] = tint.comet.r * v * hot
      comet.trailCol[at + 1] = tint.comet.g * v * hot
      comet.trailCol[at + 2] = tint.comet.b * v * hot
    }

    comet.head.position.set(comet.trail[0], comet.trail[1], comet.trail[2])
    const swell = comet.boost > 0 ? 1 + (comet.boostMul - 1) * 0.8 : 1
    comet.headMat.opacity = ends * 0.35 * entrance * swell
    comet.head.scale.set(0.35 * swell, 0.35 * swell, 1)
    ;(comet.geo.attributes.position as BufferAttribute).needsUpdate = true
    ;(comet.geo.attributes.color as BufferAttribute).needsUpdate = true
  }

  /** 彗星掠过光点：足够近即算命中，光点闪灭，彗星被弹得更快。 */
  function collide(now: number) {
    // 力度为 0 时彼此穿过。
    const force = cfg.collideForce
    if (force <= 0) return
    const hitSq = HIT_RADIUS * HIT_RADIUS
    for (const comet of cometList) {
      if (!comet.racing) continue
      const x = comet.trail[0]
      const y = comet.trail[1]
      const z = comet.trail[2]
      if (x === 0 && y === 0 && z === 0) continue
      // 每三个光点查一个：光点是一团云不是一堵墙，全查要吃掉大半帧，肉眼看不出差别。
      for (let i = 0; i < dotCount; i += 3) {
        const dx = dotHome[i * 3] - x
        const dy = dotHome[i * 3 + 1] - y
        const dz = dotHome[i * 3 + 2] - z
        const sq = dx * dx + dy * dy + dz * dz
        if (sq < hitSq && dotHitAt[i] === 0) {
          // 闪光、弹出、涟漪和彗星受到的反推，都按同一个力度缩放。
          dotHitAt[i] = 0.001
          dotFlash[i] = HIT_FLASH * force
          dotScale[i] = 1 + (HIT_POP - 1) * force
          burstAt(i, now, force)
          comet.boost = HIT_BOOST_TIME
          comet.boostMul = 1 + (HIT_BOOST - 1) * force
          comet.speed = comet.base * comet.boostMul
        }
      }
    }
  }

  function drawDots(t: number, dt: number, fadeDot: number) {
    if (!dotMesh || dotCount === 0) return
    const size = cfg.dotSize
    for (let i = 0; i < dotCount; i++) {
      const dot = dotList[i]
      const strand = strands[dot.strand] ?? strands[0]
      const spin = flow * strand.speed
      const at = i * 3
      shape.writePoint(dotHome, at, dot.s, dot.lane, spin, WOBBLE, strand.wobblePhase, t)

      // 被彗星撞过的光点：闪光、缩没，直到重生时间到。
      if (dotHitAt[i] > 0) {
        dotHitAt[i] += dt
        const age = dotHitAt[i]
        if (age < HIT_FADE) {
          const k = age / HIT_FADE
          dotAlive[i] = (1 + (HIT_POP - 1) * (1 - k)) * (1 - k * k)
          dotFlash[i] = HIT_FLASH * (1 - k * k) * (1 - k * k)
        } else {
          dotAlive[i] = 0
          dotFlash[i] = 0
        }
        if (age > HIT_RESPAWN) {
          dotHitAt[i] = 0
          dotAlive[i] = 1
          dotFlash[i] = 0
        }
      }

      const alive = dotAlive[i]
      const scale = size * dotScale[i] * alive
      dummy.makeScale(scale, scale, scale)
      dummy.setPosition(dotHome[at] + dotShift[at], dotHome[at + 1] + dotShift[at + 1], dotHome[at + 2] + dotShift[at + 2])
      dotMesh.setMatrixAt(i, dummy)

      // 闪烁：正弦取高次幂，大部分时间接近熄灭、偶尔一闪；底值保证不会全灭。
      const beat =
        1 -
        cfg.dotFlicker +
        cfg.dotFlicker * (0.08 + 0.92 * Math.max(0, Math.sin(t * dot.flickerRate + dot.pulse)) ** 2.5)
      const swollen = dotScale[i] > 1.02 ? 1 + (dotScale[i] - 1) * 0.5 : 1
      const v = dot.bright * beat * cfg.dotGlow * swollen * fadeDot * (1 + dotFlash[i]) * alive
      dotColors[at] = tint.dot.r * v
      dotColors[at + 1] = tint.dot.g * v
      dotColors[at + 2] = tint.dot.b * v
    }
    dotMesh.instanceMatrix.needsUpdate = true
    if (dotMesh.instanceColor) dotMesh.instanceColor.needsUpdate = true
    ;(dotMesh.material as MeshBasicMaterial).opacity = 0.9 * fadeDot
  }

  /** 减少动画：画一帧入场完成后的静止画面，彗星不出场。 */
  function drawStill() {
    syncColors()
    for (const comet of cometList) {
      if (comet.racing) retireComet(comet)
    }
    repelUniforms.uStrength.value = 0
    const still = ENTRANCE.cometEnd
    drawStrands(still, 1)
    drawDots(still, 0, 1)
    renderer.render(scene, camera)
  }

  function step(now: number) {
    frame = requestAnimationFrame(step)
    cfg = readConfig()
    const dt = Math.min((now - lastTime) / 1000, 0.04)
    lastTime = now

    // 平移不重建也不重播入场，静止模式下要重画一帧才看得到。
    if (cfg.shiftX !== appliedShift.x || cfg.shiftY !== appliedShift.y) {
      applyShift()
      heldFrame = false
    }

    // 循环保持运转，便于设置切回时无需重建，但时间不再流逝。
    if (!cfg.running) {
      if (!heldFrame) {
        drawStill()
        heldFrame = true
      }
      return
    }
    heldFrame = false

    // 时钟从首个绘制帧开始，入场动画在第一次被看到时播放。
    if (born === 0) born = now
    const t = (now - born) / 1000

    const fadeStrand = ramp(t, ENTRANCE.strandStart, ENTRANCE.strandEnd)
    const fadeDot = ramp(t, ENTRANCE.dotStart, ENTRANCE.dotEnd)
    const fadeComet = ramp(t, ENTRANCE.cometStart, ENTRANCE.cometEnd)

    // 缩放、颜色、排斥半径每帧读取，调整它们不会重播入场。
    syncColors()
    const fov = fovForZoom(cfg.zoom)
    if (camera.fov !== fov) {
      camera.fov = fov
      camera.updateProjectionMatrix()
    }
    repelUniforms.uRadius.value = clamp(cfg.repelRadius / (viewHeight / 2), 0.01, 3)

    // 流动量累加而不是用 t * speed 求解，否则改速度会让形体瞬移。
    flow += dt * cfg.flowSpeed
    const us = repelUniforms.uStrength
    us.value += (repelTarget - us.value) * Math.min(1, dt * 12)

    strandClock += dt
    if (strandClock >= STRAND_HZ) {
      strandClock -= STRAND_HZ
      drawStrands(t, fadeStrand)
    }

    if (rippleAwake) settle(dt)

    drawDots(t, dt, fadeDot)

    for (const comet of cometList) driveComet(comet, t, dt, fadeComet)
    tick++
    // 隔帧检测碰撞：一帧之内彗星移动的距离不足以漏过光点。
    if (tick % 2 === 0 && dotCount > 0) collide(t)

    renderer.render(scene, camera)
  }

  /* ---------------------------------------- 启动 */
  build()
  observer.observe(container)
  lastTime = performance.now()
  frame = requestAnimationFrame(step)

  return {
    rebuild() {
      build()
    },
    dispose() {
      cancelAnimationFrame(frame)
      observer.disconnect()
      container.removeEventListener('pointermove', onPointerMove)
      container.removeEventListener('pointerleave', onPointerLeave)
      container.removeEventListener('pointercancel', onPointerLeave)
      for (const d of disposables) d.dispose()
      renderer.dispose()
      // 立即释放 GL 上下文，浏览器对同时打开的上下文数量有上限。
      renderer.forceContextLoss()
    },
  }
}
