# 本体模块与参考项目对照差异清单

2026-12-01 对照。参考项目是 `OpenOntology/frontend/src`（本体管理、本体网络、图谱编辑器、映射工作台），我们的是 `console/src/routes/ontology` 和 AgentOS 的 `ontology/`、`ontology_runtime/`。7 个模块分头只读对照，每条都带两边的 `文件:行号`。字段命名差异（snake_case、number ID）不计。

分类：
- **A** 功能缺失或入口断
- **B** 交互或行为不同
- **C** 数据口径与状态不同
- **D** 文案与视觉不同
- **E** 我们多出来的

| 模块 | 条数 | 偏离最大的地方 |
| --- | --- | --- |
| 列表、详情外壳、总览 | 61 | 头部会被滚走；打开历史版本会切走背后的标签；列表排序口径 |
| 本体结构、数据映射、实例数据 | 144 | 结构画布的几个状态 bug；映射弹窗缺去草稿的入口；实例汇总条缺失 |
| 治理推演、历史版本弹窗 | 97 | 自治晋升/降级入口；恢复草稿的基线；门禁与试跑结果的跳转按钮 |
| 图谱编辑器·建模 | 91 | 术语和新建流程；规则编辑器缺一大半字段；函数参数、缓存、属性校验 |
| 图谱编辑器·运行态与哨兵 | 73 | 哨兵编辑整套没有；图数据库视图没有；图谱里不能审批 |
| 映射工作台 | 45 | 缺回图谱的按钮；未保存判定口径；保存后节点消失 |
| 本体网络 | 72 | 分析结果的叠加和清除规则；没有固定发布版本；方向、深度选项 |
| 合计 | 583 | |

下面四节是我的汇总和建议，附录是 7 个模块的逐条原文。

> **进度（2026-12-01）**：P0 已完成，即第一节 20 条和第二节 10 条；第二节第 1 条按用户决定保持「对象 / 关系 / 动作 / 函数」。领域管理已改为独立页面 `/ontology/domains`。下面这些前端已经写入，但后端还不执行，归入 P4：
> - 创建关系「源对象自身」、通知「沿关系取收件人」、删除关系的条件
> - 函数缓存策略、属性校验规则
> - 哨兵的窗口聚合和完成条件、「主对象实例 ID / 事件上下文」参数来源
> - 胖关系源端和目标端的「已灌入」版本
>
> **P1 已完成（2026-12-01）**：其余 A 类里前端能独立完成的都已补上，包括图数据库视图、运行态面板、列表卡片、治理自治入口、版本图例、映射追踪面板、实例汇总条、网络的方向和深度、`/new` 深链等。P1 期间发现以下需要后端支持的项，一并归入 P4：
> - 审批角色校验：目前只在前端拦截
> - 恢复执行
> - 逐条规则的校验结果
> - 事实的来源数据版本、置信度
> - 时态回放、通知
> - 试跑冲突明细：`runtime_state_conflicts` 目前恒为空，「Fact ID」显示不出来
> - 执行后静默刷新图谱
>
> **P2 已完成（2026-12-01）**：7 个模块的 B、C 类都按参考对齐了，版本分档也统一了：总览用三档，历史版本弹窗用五档。下面几处刻意没有照搬参考：
> - 参考里会丢数据或有 bug 的：
>   - 映射工作台保存时删掉画不出来的映射
>   - 网络里保留已删除本体的 id
>   - 网络里所有边都画箭头
>   - 图谱保存中途改动会被清掉未保存标记
> - 后端不接受的写法：名称为空、主键按属性 ID 匹配
> - 函数测试的「前端沙箱」：参考用 `new Function` 加关键字黑名单，可以被绕过，待用户决定
>
> P2 新发现、需要后端的项，归 P4：
> - 动作审批开关随自治同步
> - 归属的角色校验
> - 业务模型取数口径
> - 成品数据集预览接口
> - `resolved_object_type`
> - 只读角色
> - 触发记录 `action_results` 的效果和错误字段
>
> **P3 已完成（2026-12-01）**：D 类文案和布局都按参考原文改过了，视觉沿用 console 风格（取舍 1），说明句不加（取舍 2），数据性信息照参考显示。下面几处按用户决定，和参考不同：
> - 图谱编辑器里的叫法保持「对象 / 关系 / 动作 / 函数」
> - 映射全景画布撑满剩余高度，最矮 440px
> - 函数测试不加前端沙箱
> - 本体网络的配色补到 10 色（共享主题新增 `seriesExtended`）
> - 本体图标候选照参考 14 个，用 lucide；以前存过的制造业图标照常显示
>
> **P4 进行中（2026-12-01）**：
> - 已完成「审批角色校验」和「归属的角色校验」。同参考后端的 `require_admin`，审批裁决、归属历史实例、发布只给工作区 owner 和 admin，member 返回 403 `ontology_permission_denied`。发布也要求管理员，这一条对照时漏记了，一并补上；参考前端不拦发布按钮，我们也不拦，失败时显示后端消息。参考的「回滚」接口也要求管理员，我们没有这个接口。
> - 「只读角色」没做：参考的 viewer 在 AgentOS 没有对应角色，工作区只有 owner、admin、member；要做得先给工作区加角色，待用户定。
> - 「恢复执行」不做，用户决定记为架构不同。参考把裁决拆成三个事务：提交批准并标 `executing`、执行动作、关联结果，所以进程中途退出时需要恢复。AgentOS 的批准、执行和两条日志在同一个事务里，失败就整体回滚，日志仍是待审批，不会出现 `executing`。还剩一个缺口没处理：webhook 和通知在提交后才发，进程如果正好在这时退出，就不会补发。
> - 已完成「哨兵启停与静默、手动触发」，接口同参考：`PATCH /sentinels/{id}/operational-state` 按发布 ID 和 `enable_generation` 做乐观锁，停用清命中，重新启用写 `builtin_activation`；`POST /sentinels/run` 同步评估全部启用的哨兵，来源记为 manual。图谱哨兵引擎面板在发布态显示「启用/停用」「静默/解除静默」，标题栏有「手动触发」，触发日志里标「本次手动触发」。两者都不限角色，同参考。
> - 已完成「变化执行链（CDC）状态」，同参考：`GET /sentinels/cdc-status` 默认只统计当前发布的 outbox，死信或重试不为 0、或开启 Worker 时 Worker 没在跑，判为异常；在途事件不为 0 判为处理中。哨兵引擎面板在发布态显示状态块（Worker、各状态条数、最近错误）。Worker 是否在跑只反映处理本次请求的后端进程。
> - 已完成「动作审批开关随自治同步」：后端读发布节点的工作区时，动作的审批开关叠加运行表里的生效值；图谱自治面板切换成功后，同步本地动作的审批开关，不进撤销栈、不标未保存（同参考 `AutonomyPanel.tsx:69-76`）。草稿仍显示快照原值，发布时没改过的动作沿用线上闸门。
> - 已完成「试跑冲突明细」：原先 AgentOS 完全没有运行态冲突检测，发布会悄悄覆盖动作改过的值。现在照参考在影响分析里比对当前正式实例与试跑候选（属性、对象存在性、关系），最新事实不是来自数据湖（`release://`、`pipeline`）就列为冲突，带来源和 Fact ID；发布时加锁后再查一次，有冲突返回 409 `runtime_state_conflict`。前端冲突区原本就照参考做好了，现在有了数据。顺带把「图投影未就绪」的阻断项改用 `ontology_projection_not_ready`，原来和冲突共用一个码，会被冲突区过滤掉。
> - 「执行后静默刷新图谱」无需改动，记为架构不同。参考的图谱 store 存着整份运行态实例和日志，执行或批准后调用 `loadFromBackend` 整份重载。我们的 store 只存结构（当前发布工作区不返回实例），依赖实例的面板都在打开时各自取数，动作面板执行后会重取候选实例（`action-runner.vue:139`），运行历史裁决后会刷新（`run-history.vue:136`），面板同时只开一个，所以执行后不存在过期数据。整份重载反而会清掉选中、重建画布。
> - 已完成「保存冲突时强制覆盖」：后端保存草稿结构时 `base_revision` 显式传 null 就跳过版本比对（同参考），不传这个字段仍是 422。图谱照参考 Header：冲突时标题栏的「其他会话已修改」旁边直接给「重新加载」「强制覆盖」，强制覆盖先确认（参考原文）；原来那个带「取消」的冲突弹窗去掉了。
> - 已完成「哨兵触发记录的效果和错误字段」：同参考 `evaluator._append`，触发记录的每条动作结果带上 target_instance_id、edge、match_key、effects、error_message、validation_errors；快照里找不到的动作也记一条失败结果。前端先用触发记录自带的，按日志 ID 能查到动作日志时以日志为准（webhook、通知的发送结果只回写日志）。
> - 「逐条规则的校验结果」不做（用户 2026-12-02 决定），记为参考也没有：参考 `ActionRunner.tsx:395-410` 渲染 `result.validations`，但它的后端和本地引擎都不生成这个字段，实际从不显示。我们和参考实际运行时一样，失败原因放在「错误」区。附录第 782 条的「逐条校验结果」一并按此处理。
> - 已完成「事实的来源数据版本」：后端灌入和发布原本就写了来源数据版本，只是接口没返回；现在事实接口和事实流返回 `source_dataset_version_id` 和「数据集名 vN」。图谱事实抽屉照参考加了数据库图标的来源版本标签（参考显示 ID 前 8 位，我们的 ID 是数字，改显示「数据集名 vN」，悬停看版本 ID）。「置信度」不做，记为参考也没有：参考只有发布时写 1.0，界面只在小于 1 时显示，实际从不显示；AgentOS 也不加这一列。
> - 已完成「通知记录」：同参考 `Notification`，AgentOS 新增 `ontology_notifications` 表（迁移 0047），动作的通知规则在执行事务里写入站内通知，效果记为 delivered；外部通道、收件人或正文为空时在校验阶段判失败，不伪造送达（同参考 `action_notification_effect.py`），模拟执行也一样。原来通知只在提交后写一行日志。接口 `GET /sentinels/notifications`；图谱运行历史加了「通知」标签页，版式照参考。
> - 已完成「实例集合指标」：后端新增 `GET /object-types/{type_id}/aggregates`，同参考，把当前发布里该类型启用的对象集函数在全部实例上求值；图谱实例浏览照参考加了「集合指标」条（基于 N 条实例、刷新、每个函数一张指标卡、失败显示「计算失败」）。和参考不同：参考的 TypeScript 函数由前端引擎兜底计算，我们按用户此前决定不做前端沙箱，TypeScript 函数显示「计算失败」，悬停看原因。
> - 已完成「事实的时态回放」：后端新增 `GET /instances/{instance_id}/as-of?t=`，同参考 `instance_as_of`，按该时刻前每条属性链的最新事实投影出属性、派生值和是否存在；图谱事实抽屉底部照参考加了回放区（时刻、现在、回放、清除；结果显示「时刻的世界 / 实例已被删除」、事实数和属性列表）。参考底部那句「追加式事实流…」说明按取舍 2 不加。
> - 「成品数据集预览接口」不加，用户 2026-12-02 决定记为已等价：参考把成品数据集预览放在 `/curated/{id}/preview`，我们只有 `/datasets/{id}/preview`，但对成品数据集规则相同（只读最新版本，待审核 409 `dataset_review_pending`、已驳回 409 `dataset_rejected`）；前端的空列退回数据集列、「当前数据集暂无可预览数据」P2 已照参考。附录里「待确认：数据预览接口」一条按此关闭。
> - 已完成「业务模型取数口径」：参考取绑定该本体、最近更新的业务澄清会话的画布。AgentOS 没有业务澄清会话，业务模型由 `OntologySemanticWrite` 写进各版本的语义层；原来固定取最新草稿、没有再取当前发布，会漏掉写进较早草稿的新画布，或拿到最新草稿里从发布带来的旧画布。现在照参考的「最近更新」口径，在本体全部版本里取最后一次写入的画布。只改后端，前端每次打开重新取数 P2 已照参考。
> - 已完成「`resolved_object_type`」：后端解析规则对齐参考的三级顺序（现存绑定 → 绑定失效或没绑定时按 entity_class 匹配对象名、再匹配显示名 → auto_create；bound 只认现存绑定），灌入、门禁、总览计数共用。读工作区时对象映射叠加 `binding_mode` 和 `resolved_object_type`，保存时剥掉。前端原来三处各自按名称匹配（规则还不一致），统一成 `routes/ontology/mapping-target.ts`：照参考 `target_object_type_id || resolved_object_type.id`，本地绑定只在指向现存类型时优先。附录里「对象映射怎么对应到对象类型」「映射目标的解析方式不同」两条按此关闭。
> - P4 最后一组「前端能填、后端不执行的字段」（2026-12-02）：
>   - 已完成，同参考：建关系的「源对象自身」、解除关系的条件、通知「沿关系取收件人」、哨兵参数的「主对象实例 ID / 事件上下文」（前端两个选项不再置灰，存成 `{source_type: …}`）、事件模式的窗口聚合和完成条件。条件写错时报错，不再当成「不成立」。
>   - 顺带修了事件模式的一个原有问题：同一批事件里同一实例完成两次时命中键相同，插入撞唯一索引，整批评估失败。以前没有事件模式的测试，这次补上了。
>   - 不做，记为参考也没有：函数缓存策略、属性的最小值/最大值/正则。参考同样只保存和展示，写实例时只检查必填和类型。
>   - 胖关系两端的「已灌入」版本 P2 已完成。
>
> **P4 全部处理完（2026-12-02）。**


## 一、会出错的（建议直接修）

标「已核实」的是我打开代码亲自确认过的；其余由对照子任务读代码得出，没有逐条复核。

| # | 问题 | 位置 | 备注 |
| --- | --- | --- | --- |
| 1 | 图谱右键「删除…」不弹确认，直接级联删除（能撤销，但看不到影响预览） | `graph/components/graph-canvas/index.vue:330,337` | 已核实 |
| 2 | 拖线建关系可能连不上：目标锚点设了 `:is-connectable="false"`，和源锚点位置重合 | `graph/components/object-node/index.vue:51-57` | 已核实代码，是否真连不上待实测 |
| 3 | 从实例浏览点「执行动作」，带进去的实例被立即执行的 watch 清空，换成第一条 | `graph/components/runtime/action-runner.vue:53-63` | 已核实 |
| 4 | 图谱实例浏览里对象值显示成 `[object Object]` | `graph/components/runtime/instance-browser.vue:63-66` | 已核实 |
| 5 | 发布前检查的「基线已变化，请先合并最新发布」永远不出现：判断条件恒真，`repairable` 算了没用 | `detail/components/versions-modal/components/release-review-modal/index.vue:80-92` | 已核实 |
| 6 | 从历史发布创建的恢复草稿，没有以当前发布作验证基线，发布前检查会判「基线过期」 | 前端 `create-branch-modal/index.vue:47-50`；后端 `DraftCreateRequest` 只有标签和描述 | 已核实；要后端配合 |
| 7 | 本体结构：拖动保存布局后，一切 L1/L2 位置就退回去（新坐标只进了锚点，没进建图） | `detail/tabs/design/components/structure-canvas/index.vue:87-90,118` | 已核实 |
| 8 | 本体结构：关面板、点空白、按 Esc 都清不掉哨兵高亮 | 同上 `:258-275,346-354` | |
| 9 | 本体结构：保存布局遇到发布已更新（404），画布整块重载并跳回 L1，没有提示 | 同上 `:109`，`design/index.vue:78-80` | |
| 10 | 打开历史版本会把背后的标签切回总览（参考只开弹窗、不动标签） | `detail/index.vue:37-58` | 两个模块都报了 |
| 11 | 关系映射的「已灌入 vN」永远显示不出来，后端只给对象映射回填了版本 | `detail/tabs/data-mapping/mapping-model.ts:513-514` | 要后端配合 |
| 12 | 治理推演的执行日志没按当前发布过滤，KPI 和执行履历会混入旧发布的记录 | `detail/tabs/governance/index.vue:95-97,210-214` | |
| 13 | 治理链路要等 10 个查询全部成功才出图，任一失败整块报错 | `detail/tabs/governance/index.vue:145,239` | |
| 14 | 图谱删除函数后，计算属性留着悬空的 `function_id`，引用它的规则也不禁用 | `graph/model.ts:469-495` | |
| 15 | 图谱保存被 422 拒绝时，丢掉了后端给的具体错误，只说「N 个问题」 | `graph/store.ts:256-257` | |
| 16 | 函数体的示例占位符用了箭头函数，后端表达式引擎不支持 | `graph/components/definition-panel/function-form.vue:43-47` | |
| 17 | 只读态拖动节点后，撤销按钮能点（快捷键被拦） | `graph/components/graph-toolbar/index.vue:57-66` | |
| 18 | 映射工作台：保存成功后，没连线的节点从画布消失；只加节点不算改动，离开也不拦 | `mapping/index.vue:94-96,384-387` | |
| 19 | 本体网络：实例详情、路径、推演没固定在建图时的发布版本，发布切换后画布和分析可能来自两个版本 | `network/use-network-explorer.ts:67,269-274,321-326` | 要后端配合 |
| 20 | 详情页头部会被滚走：参考在治理、实例、映射标签吸顶，在总览、结构固定一屏 | `detail/index.module.css:1-10,39-41` | |

## 二、和「新建本体后加不了东西」直接相关的（优先改回）

1. **术语**：图谱里的「对象 / 关系 / 动作 / 函数」，统一改回参考的「对象实体 / 实体关系 / 执行动作 / 激活函数」。涉及头部统计、工具栏、右键菜单、空态按钮、面板标题。
2. **新建入口**：工具栏一个「+」下拉，改回四个独立按钮。
3. **新建流程**：现在点一下就生成默认元素（object_N、新对象 N）。改回参考的做法：打开空白创建表单，点「应用到画布」才生效，可以取消。编辑时，面板内的修改也是点「应用」才提交。
4. **关联对象自选**：新建关系、动作、函数时，在表单里选源、目标和关联对象。现在是自动绑定当前选中的对象或第一个对象，没有对象时连函数也建不了。
5. **拖线建关系**：见第一节第 2 条。
6. **选中与打开**：单击只选中，双击才打开面板；点空白只清选中，不关面板。
7. **哨兵**：图谱里完全没有哨兵入口。参考有「哨兵引擎」：草稿态可新建、编辑、删除，编辑内容包括监听对象、对象关联、句式条件、事件模式、动作绑定和触发设置；各阶段都能查看。
8. **规则编辑器缺字段**：
   - 创建对象：属性映射
   - 创建关系：目标来源、目标值
   - 更新属性：值来源
   - 调用接口：请求方法、请求体、请求头
   - 发送通知：渠道、接收人来源
   - 规则和参数：上移下移、描述
9. **函数、属性缺字段**：函数参数编辑、缓存策略、按类型预填的函数体模板；属性的最小值、最大值、正则校验，以及来源字段血缘。
10. **跳转到草稿编辑的入口**：
    - 图谱阶段条的「返回版本演进」
    - 数据映射血缘弹窗的「前往图谱页创建草稿」
    - 映射工作台头部的「模型结构」
    - 试跑结果的「打开试跑图谱」
    - 试跑门禁的「完善映射」

## 三、需要你拍板的

1. **我们多出来的约 100 条（E 类）怎么办？** 例如报错重试、保存冲突横幅、筛选写进地址栏、保存后定位到卡片、读屏支持、推演结果明细。
   - 我的建议：不改变参考交互的保留；会改变参考交互的，按参考改。比如搜索选中后自动开面板、点空白清掉搜索，这类本身也列在 B 类里。
2. **需要后端先补接口的，做不做、什么时候做？** 共 14 项：
   1. 哨兵启用/停用、静默
   2. 哨兵手动触发
   3. 变化执行链（CDC）状态
   4. 实例集合指标
   5. 事实的时态回放
   6. 通知记录
   7. 保存冲突时强制覆盖
   8. 本体网络 `fresh` 刷新
   9. 本体网络固定发布版本
   10. 恢复草稿的基线
   11. 关系映射已灌入版本回填
   12. 审批权限（console 有没有管理员角色）
   13. 保存后的哨兵触发汇总
   14. 本体网络一次最多 12 个本体
3. **原先约定的取舍，这几处要你再确认**：
   - **跳到 console 没有的页面，维持不做？** 「在线配置」「去业务澄清补齐」「在数据管理中查看」「在数据资产湖中查看」「对话」「本体助手」。
   - **算说明还是算数据？**（算说明就按取舍 2 删，算数据就保留）
     - 面板里按阶段显示的只读横幅
     - KPI 下面的「覆盖 N 类对象实体」
     - 映射清单里的元素技术名
     - 资产和节点上的「N 行 · N 字段」
   - **领域管理**：参考放在设置页，我们放在列表页的弹窗里（你 12-01 定的），维持？
   - **图标**：参考对象类型用 emoji，我们用 lucide 名字，emoji 在我们的节点上显示不出来。改成兼容两种？
   - **导出格式**：图谱页导出，参考是 `{ontology, nodes, edges}`，我们是 `ontology-structure v1`（和后端导入格式一致）。维持我们的？
4. **我按取舍 2 删多了的，会直接改回，不用你定**：
   - placeholder：「仅模拟，不写入真实数据」「搜索实例、主键或字段值」等
   - 操作反馈：导出成功提示、类型画像的过滤提示、加载文案
   - 我自己加的说明句：自治面板说明、校验弹窗空态说明

## 四、建议的修复顺序

| 批次 | 内容 | 依赖 |
| --- | --- | --- |
| P0 | 第一节会出错的，以及第二节加东西的入口 | 第一节第 6、11、19 条要后端，其余纯前端 |
| P1 | 其余 A 类缺失功能里，前端能独立完成的（如图数据库视图、自治晋升/降级入口、版本图例、映射追踪面板） | 无 |
| P2 | B、C 类交互和数据口径 | 无 |
| P3 | D 类文案与视觉，全部按参考改回，只保留 console 视觉风格（取舍 1） | 无 |
| P4 | 需要后端的那 14 项 | 看第三节第 2 条的决定 |

P0 到 P3 加起来有四五百条，要分好几轮做。每轮做完跑类型检查、lint 和单元测试，页面由你验收。

---

# 附录：逐条原文

以下是 7 个对照子任务的原文，没有改动。条目里的「已知取舍 N」对应的是用户此前确认过的取舍：
1. 视觉按 console 风格
2. 少副文字
3. 不做旧详情页、智能建议、「对话」「在线配置」
4. 图谱和映射工作台全屏
5. 列表分页条数、不拖拽
6. 不做粒子和播放
7. 版本演化图用 cytoscape
8. 未发布按空发布展示
9. 图谱完整编辑

## 附录 1　列表、详情外壳、总览（61 条）

**对照审计清单：本体列表、详情外壳、总览标签（含版本演化图、业务语义区块）**

路径前缀：参考 = `OpenOntology/frontend/src/`，我们 = `console/src/routes/ontology/`

**A 功能缺失或入口断**
- 缺 `/ontologies/new` 深链：参考用这个地址进列表页并自动打开新建弹窗，关弹窗或建好后再回到 `/ontologies`。参考 `App.tsx:206`、`pages/ontologies/list/OntologyListPage.tsx:447,450,517,581`；我们 无（`routes/index.ts:252` 只有列表）
- 导出成功后没有提示：参考弹「本体结构 JSON 已下载」，我们成功时什么都不提示。参考 `pages/ontologies/detail/OntologyDetailPage.tsx:111`；我们 `detail/index.vue:125-143`
- [已知取舍3] 卡片底部的「对话」按钮（未发布时禁用并提示，点击跳 `/agent?ontology_id=`）没做。参考 `list/OntologyListPage.tsx:412-422,693`；我们 `list/index.vue:375-391`
- [已知取舍5] 卡片拖拽排序没做，排序也不再存 localStorage。参考 `list/OntologyListPage.tsx:485-503`、`list/cardOrder.ts:1-76`；我们 无
- [已知取舍2] 四张 KPI 卡底部的释义行去掉了（「结构冻结于版本，演进可对照」「实例与当前结构对账，来源可追」「追加式留痕，可回放与追溯」）。参考 `detail/tabs/OverviewDashboard.tsx:399,414,451`；我们 `detail/tabs/overview/components/kpi-rail/index.vue:58-130`
- [已知取舍2] 列表相关说明去掉了：新建卡副标题「快速创建本体模型」、表单弹窗描述、图标说明「所选图标将作为本体头像…」、空态说明句。参考 `list/OntologyListPage.tsx:244,127-131,208,684`；我们 `list/index.vue:302-338`、`list/components/ontology-form-modal/index.vue:137-197`
- [已知取舍2] 详情和总览的副标题去掉了：本体名下方「本体详情 · 点击返回总览」、「本体概况」后的「当前发布投影」。参考 `detail/OntologyDetailPage.tsx:188-191`、`detail/tabs/OverviewDashboard.tsx:369`；我们 `detail/index.vue:198-199`、`detail/tabs/overview/index.vue:151`
- [已知取舍2] 版本演化画布右下的操作提示「拖拽平移 · 滚轮缩放」去掉了。参考 `detail/tabs/VersionEvolutionCard.tsx:516`；我们 无

**B 交互或行为不同**
- 打开历史版本弹窗会改动背后的标签。参考只改组件状态、不动 URL，背后标签保持不变，关掉弹窗还在原标签。我们把 URL 改成 `?tab=versions`，背后标签被切回总览，关掉后也停在总览。头部「历史版本」按钮和治理推演里「在版本草稿中调整」等入口都受影响。参考 `detail/OntologyDetailPage.tsx:79-88,279,317,326`；我们 `detail/index.vue:37-58`
- 头部会被滚走。参考在总览和结构标签固定视口、内容区内滚动，在治理、实例、映射标签让头部吸顶，所以标签栏、版本徽标和四个操作按钮始终看得见。我们是整页滚动、头部不吸顶，长内容时这些入口会滚出视野。参考 `detail/OntologyDetailPage.tsx:164-180`；我们 `detail/index.module.css:1-10,39-41`、`detail/types.ts:15`
- 表单的领域字段换了做法。参考只能从已有领域里选，没有领域时显示「暂无可用领域 前往设置」，跳 `/settings/domains`。我们用可搜索的下拉，输入新名称会出现「新建领域「x」」，保存本体时由后端一并建出这个领域，没有「前往设置」入口。参考 `list/OntologyListPage.tsx:149-166,718,731`；我们 `list/components/ontology-form-modal/index.vue:54-71,153-163`
- [已知取舍4] 映射工作台入口：参考跳 `graph?view=mapping`，在同一个图谱页里切换视图；我们跳独立的映射路由。参考 `detail/OntologyDetailPage.tsx:268`；我们 `detail/index.vue:149-151`
- 运行趋势图的图例不能点了。参考用 ECharts 自带图例，点一下可以隐藏或显示某个系列；我们把它关掉，换成静态的 HTML 图例。参考 `detail/tabs/RuntimeTrendChart.tsx:44-52`；我们 `detail/tabs/overview/components/runtime-summary/index.vue:170,246-250`
- 切换运行汇总时段时的加载表现不同。参考在旧图上叠一个转圈，配文「正在读取所选时段的运行记录…」；我们首次显示骨架，之后只把旧图调淡，没有文案。参考 `detail/tabs/OverviewDashboard.tsx:531-536`；我们 `runtime-summary/index.vue:103-104,227,243,252`
- 版本演化小地图有三处不同。参考始终显示小地图，可用键盘 Enter/空格适应画布，点击后退出聚焦并清掉选中。我们只在版本数大于 1 时显示，`aria-hidden`、不能用键盘，点击只平移视口。参考 `detail/tabs/VersionEvolutionCard.tsx:384-396,484-498`；我们 `detail/components/version-graph/index.vue:317-326,417-444`
- [已知取舍2·待确认] 待处理事项的 hint 位置不同：参考在每行里直接显示，我们只在悬停提示里显示。参考 `detail/tabs/OverviewDashboard.tsx:353,358`；我们 `detail/tabs/overview/index.vue:133`
- 表单提交按钮的禁用时机不同：参考在名称或领域为空时禁用按钮；我们按钮一直可点，提交时再给行内错误。参考 `list/OntologyListPage.tsx:220`；我们 `list/components/ontology-form-modal/index.vue:102-107`
- 卡片描述不能用 Tab 聚焦了：参考的描述是可聚焦按钮，我们设了 `tabindex="-1"`。参考 `list/OntologyListPage.tsx:370-378`；我们 `list/index.vue:359-367`

**C 数据与状态**
- 列表默认排序口径不同：参考按创建时间倒序，我们按更新时间倒序，编辑任一本体后它会跳到最前面。参考 `list/cardOrder.ts:42-45`、`list/OntologyListPage.tsx:482`；我们 `list/helpers.ts:55-57`、`list/index.vue:117`
- 版本阶段的判定和配色不同。参考：所有发布版同色（「发布」），`superseded` 的草稿算「试跑态」，图例是草稿/试跑/发布。我们：非当前的发布版和 `superseded` 草稿都灰显为「已归档」，图例是当前发布/草稿/试跑/已归档。参考 `detail/tabs/VersionEvolutionCard.tsx:52-62,420-424`；我们 `detail/components/version-tree/index.ts:27-41`、`version-graph/legend.vue:5-10`
- 事实流 KPI 取法不同：参考列前 4 类，再加注「另有 N 个类型未列出，合计 X 条」；我们列前 3 类，其余合并成「其他」，没有这句注。参考 `detail/tabs/OverviewDashboard.tsx:305-309,448-450`；我们 `detail/tabs/overview/overview-model.ts:80-89`
- 实例来源环形图的排序和配色不同：参考按数量倒序，按名次取色；我们按固定来源顺序、固定配色，超过 7 类合并成「其他」，另加了「试跑」来源名。参考 `detail/tabs/OverviewDashboard.tsx:304,318-322`；我们 `overview-model.ts:32-62`
- 头部版本徽标的兜底不同：参考依次取 `current_release_version`、`version`，都没有时显示 `v0`；我们显示「未发布」（只影响没有发布的老本体）。参考 `detail/OntologyDetailPage.tsx:252`；我们 `detail/index.vue:69-73`
- 导出文件名不同：参考用 `version`，为空时用 `draft`，并把 `\/:*?"<>|` 替换掉；我们用 `current_release_version ?? version`，不清理非法字符。参考 `api/ontologies.ts:79-92`；我们 `detail/index.vue:135`
- 本体名称最长：参考 200 字，我们 128 字（跟随后端限制）。参考 `list/OntologyListPage.tsx:139`；我们 `list/helpers.ts:7`
- 未知图标的兜底不同：参考回退到「network」；我们拼成 `i-lucide-<key>`，导入包里的图标名在 lucide 里不存在时会显示空白。参考 `components/OntologyAvatar.tsx:45-47`；我们 `list/helpers.ts:43-47`
- 领域下拉的排序不同：参考按 zh-CN 拼音排序；我们直接用后端的 `order_by name`（按码位排）。参考 `list/OntologyListPage.tsx:471-473`；我们 `list/index.vue:92-97`、`list/components/ontology-form-modal/index.vue:57-64`
- 列表加载失败的表现不同：参考在网格里放一张卡片，文案「本体列表加载失败，请检查网络连接后重试。」加「重新加载」；我们在网格上方放 UAlert，显示后端原始报错加「重试」。参考 `list/OntologyListPage.tsx:669-679`；我们 `list/index.vue:275-282`
- 总览加载失败的表现不同：参考是「当前发布投影读取失败，请稍后重试。」加「重新加载」；我们是「总览加载失败」、后端原始报错加「重试」。参考 `detail/tabs/OverviewDashboard.tsx:281-295`；我们 `detail/tabs/overview/index.vue:116-127`
- 版本演化读取失败的表现不同：参考是「版本演化读取失败 / 请刷新页面后重试」，没有按钮；我们显示原始报错，并带「重试」按钮。参考 `detail/tabs/VersionEvolutionCard.tsx:407-414`；我们 `detail/tabs/overview/components/version-evolution/index.vue:53-56`
- [已知取舍1] 加载态从带文案的转圈（「正在读取当前发布投影…」「加载本体列表...」）换成了骨架屏。参考 `detail/tabs/OverviewDashboard.tsx:297`、`list/OntologyListPage.tsx:665-668`；我们 `detail/tabs/overview/index.vue:110-114`、`list/index.vue:324-326`

**D 文案与视觉**
- 总览布局目标不同：参考按单屏不滚动设计（用 vh 夹取高度，网格 flex-basis 为 0）；我们按自然高度排，可能需要整页滚动。参考 `detail/tabs/overview-dashboard.css:103-113`、`detail/OntologyDetailPage.tsx:169-173`；我们 `detail/tabs/overview/index.module.css:11-18`
- 历史版本弹窗标题：参考「本体版本演进」，我们「历史版本」。参考 `detail/OntologyDetailPage.tsx:336`；我们 `detail/components/versions-modal/index.vue:254`
- 治理推演的待审批角标：参考是红色（危险色），带 title 和 aria-label「N 条动作待人工审批」；我们是警告色 subtle 徽标，没有提示也没有读屏文字。参考 `detail/OntologyDetailPage.tsx:227-236`；我们 `detail/index.vue:64-66`
- 待处理事项的配色和文案：参考 warn 整行琥珀底、action 整行红底，末尾「还有 N 条待处理」；我们整行中性，只给图标上色（warn 蓝、action 琥珀），末尾「还有 N 条」，并多了「去处理」字样。参考 `detail/tabs/overview-dashboard.css:40-41`、`OverviewDashboard.tsx:363`；我们 `detail/tabs/overview/index.module.css:181-187`、`index.vue:137,145`
- 映射全部已绑定时的文案：参考「当前未发现未绑定映射」，我们「全部已显式绑定」。参考 `detail/tabs/OverviewDashboard.tsx:432`；我们 `kpi-rail/index.vue:115`
- 版本回放每一步的文案改了，例如：
  - 参考「完成验证并晋级，发布 vX（当前运行版本）」，我们「通过试跑，发布为 vX（当前发布）」
  - 参考「已完成隔离试跑，等待发布决策」，我们「完成试跑，等待发布」
  - 参考「派生，进入草稿态」，我们「派生」或「新建草稿」

  参考 `detail/tabs/VersionEvolutionCard.tsx:135-153`；我们 `detail/components/version-tree/index.ts:197-207`
- 版本演化状态栏文案：参考初始为「准备播放 · 逐步回看真实版本演化」，全貌时为「已加载完整版本结构 · N 个快照节点」，状态栏常驻；我们初始为空，全貌时为「N 个版本」。参考 `detail/tabs/VersionEvolutionCard.tsx:285-291,515`；我们 `version-graph/index.vue:88-96,458`
- 版本节点提示里的阶段名：参考是草稿态/试跑态/发布态；我们是当前发布/已归档/草稿/试跑/已发布为 vX，并在没有 label 时用描述补上。参考 `detail/tabs/VersionEvolutionCard.tsx:58-62,472`；我们 `version-graph/index.vue:81-84`
- 图标候选和配色：参考 14 个通用行业图标（医疗、金融、法律等），每个图标有自己的底色；我们 16 个偏制造业的图标，全部用主色。总览概况头像：参考是固定的网络 SVG，我们用本体自己的图标。参考 `components/OntologyAvatar.tsx:26-41`、`detail/tabs/OverviewDashboard.tsx:225-235,371`；我们 `list/helpers.ts:23-40`、`detail/tabs/overview/index.vue:153`
- 表单字段标签缩短了：本体名称 → 名称，所属领域 → 领域，本体描述 → 描述，本体图标 → 图标；placeholder 例子从「供应链知识本体」改成「设备运维本体」。参考 `list/OntologyListPage.tsx:136,142,147,171,184`；我们 `list/components/ontology-form-modal/index.vue:149-178`
- Toast 文案有改动：
  - 编辑：参考「本体信息已更新」，我们「已保存修改」
  - 删除：参考「本体已删除」加描述，我们「「x」已删除」
  - 删除失败：参考「本体删除失败」，我们「删除失败」
  - 导入失败：参考分四种标题（无法导入本体 / 文件超过大小限制 / 文件内容无法识别 / 本体导入失败），我们统一成「导入失败」
  - 导入成功：参考「本体导入完成」加描述，我们「已导入「x」」
  - 导出失败：参考「本体结构导出失败」，我们「导出失败」

  参考 `list/OntologyListPage.tsx:525,533,536,543,551,555,564,572`、`detail/OntologyDetailPage.tsx:121`；我们 `list/components/ontology-form-modal/index.vue:124`、`list/index.vue:208,210,217,236`、`detail/index.vue:139`
- 删除确认文案：参考是「本体结构、数据映射与版本记录将被永久移除。此操作无法撤销，请确认你不再需要这些内容。」，按钮「删除本体」；我们缩成一句，按钮只写「删除」。参考 `list/OntologyListPage.tsx:740-741`；我们 `list/index.vue:422,429`
- 列表空态标题：参考「还没有创建本体」，我们「还没有本体」。参考 `list/OntologyListPage.tsx:683`；我们 `list/index.vue:332`
- 卡片时间：参考在视口小于 1400px 时隐藏，悬停显示「最近更新：…／创建时间：…」；我们按卡片宽度隐藏，没有悬停提示。参考 `list/OntologyListPage.tsx:301-303,425-431`；我们 `list/index.vue:378`、`list/index.module.css:361-370`
- 头部版本徽标的提示：参考「当前最新发布版本」，我们「当前发布版本」。参考 `detail/OntologyDetailPage.tsx:247`；我们 `detail/index.vue:215`
- 运行趋势横轴日期：参考 `MM-DD`，我们 `M/D`；时段选项：参考「近7天 / 近30天」，我们「近 7 天 / 近 30 天」。参考 `detail/tabs/RuntimeTrendChart.tsx:17-21`、`runtimeSummaryRange.ts:22-23`；我们 `overview-model.ts:120-123`、`runtime-range.ts:14-15`
- [已知取舍1] 去掉了玻璃质感、面板依次入场动画、KPI 数字滚动（AnimatedNumber）、卡片上浮、当前版本节点的脉冲光圈。参考 `detail/tabs/overview-dashboard.css:504-513`、`detail/tabs/OverviewDashboard.tsx:84-102,165,391`；我们 无

**E 我们多出来的**
- 列表多了「管理领域」按钮和领域管理弹窗：表格内就地增删改，有本体引用的领域禁用删除。参考把领域管理放在 `/settings/domains` 设置页。记忆里记的是用户已确认的方案，但不在这次的 7 条取舍里。参考 `pages/settings/tabs/DomainSettingsTab.tsx:1-282`；我们 `list/index.vue:268,417`、`list/components/domain-manage-modal/index.vue`
- 列表的关键字、领域、页码、每页条数会写进 URL。参考 无；我们 `list/index.vue:39-42`
- 新建或编辑保存后：重新拉列表、翻到它所在的页、被筛选挡住时清掉筛选、`?highlight` 高亮并滚动到它。参考 无；我们 `list/index.vue:169-192`
- 导入返回 422 时，在列表上方列出逐条校验错误。参考 无；我们 `list/index.vue:239-241,284-299`
- 表单关闭时，有改动会弹「放弃未保存的修改？」；名称冲突显示在名称字段下。参考 无；我们 `list/components/ontology-form-modal/index.vue:50,128,142,149`
- 新建本体时，如果列表正按某个领域筛选，就预选这个领域。参考 无；我们 `list/components/ontology-form-modal/index.vue:85-86`
- 筛选后的空态里多了「清除筛选」按钮。参考 无；我们 `list/index.vue:334-336`
- 详情页区分 404 和其他错误：404 显示「本体不存在」加「返回本体管理」，其他错误带重试。参考任何失败都只显示 `Ontology not found`。参考 `detail/OntologyDetailPage.tsx:161`；我们 `detail/index.vue:108,182-192`
- 没有发布版本的老本体，总览和运行汇总按「空的发布版本」显示空数据，不发请求。参考 无；我们 `detail/tabs/overview/index.vue:33-46,60-62`、`runtime-summary/index.vue:75-80`、`detail/empty-release.ts`
- 运行汇总有单独的错误态和「重试」（参考失败时只显示空图）。参考 无；我们 `runtime-summary/index.vue:221-224`
- 版本演化里选中一个版本后，出现「在历史版本中查看」，点了打开历史版本弹窗并定位到那一行（`?version=`）。参考 无；我们 `version-graph/index.vue:460-469`、`detail/tabs/overview/components/version-evolution/index.vue:66-69`、`detail/index.vue:52-58`
- 待处理事项每行末尾多了「去处理 →」字样（参考只有一个箭头图标）。参考 `detail/tabs/OverviewDashboard.tsx:359`；我们 `detail/tabs/overview/index.vue:137`
- 版本演化悬停节点时状态栏显示该版本；另给读屏和键盘提供一份隐藏的版本按钮列表。参考用 SVG title，节点本身可聚焦；我们 `version-graph/index.vue:350-359,473-477`

总计：A 8 条（6 条已知取舍）、B 10 条（2 条已知取舍，其中 1 条待确认）、C 13 条（1 条已知取舍）、D 17 条（1 条已知取舍）、E 13 条，共 61 条。

## 附录 2　本体结构、数据映射、实例数据（144 条）

参考路径相对 `OpenOntology/frontend/src/pages/ontologies/detail/`，我们的路径相对 `console/src/routes/ontology/detail/`。三块各由一个子任务对照实际代码逐条核过。下列几条我又亲自看了代码，结论成立：结构画布的 overlay 没进建图、哨兵高亮清不掉、映射弹窗缺草稿入口、关系映射的已灌入版本恒为 null、实例数据的版本弹窗入口没了。

#### 本体结构

**A 功能缺失或入口断**
- 业务文档正文里的图片不能点开放大（参考用 ZoomableImage）。`参考 tabs/StructureDocDialog.tsx:52` `我们 tabs/design/components/doc-modal/index.vue:144-151`

**B 交互或行为不同**
- 保存布局后，新坐标只用在了锚点上，没有进建图，`graph` 还是按 props.workspace 建的。所以保存后一切 L1/L2，刚拖好的位置就退回去了。参考把新坐标并进 effectiveWorkspace 再重建。`参考 tabs/ModelStructureView.tsx:435-446,596` `我们 tabs/design/components/structure-canvas/index.vue:87-90,106-108,118`
- 哨兵高亮清不掉。点节点、点关系、点空白、按 Esc、关面板，都只清了 activeSentinelId，没清 sentinelId，面板关了高亮和摘要条还在。参考这几处都会清 sentinelId。`参考 tabs/ModelStructureView.tsx:681-693,910-915,1036-1043,1122` `我们 tabs/design/components/structure-canvas/index.vue:258-275,346-354,541`
- 选中的节点、关系或哨兵被右侧 340px 面板挡住时，参考会保持缩放、把视口平移过去（computePanelYieldViewport），我们没有这一步。`参考 tabs/ModelStructureView.tsx:888-917,955-958,1040、tabs/structureGraphModel.ts:868-911` `我们 无`
- 保存布局返回 404 时，参考在后台静默刷新，画布不动，提示「发布版本已更新，已刷新」。我们触发 reload 走非静默加载：画布换成骨架再重建，层级回到 L1，也没有提示。`参考 tabs/ModelStructureView.tsx:613-616,1068` `我们 tabs/design/components/structure-canvas/index.vue:109、tabs/design/index.vue:78-80,97`
- 搜索选中一项后，我们会顺带打开详情面板；参考只聚焦和高亮，不开面板。`参考 tabs/ModelStructureView.tsx:838-854` `我们 tabs/design/components/structure-canvas/index.vue:211-230`
- 点画布空白时，我们会把搜索高亮和搜索词一起清掉；参考只关面板，搜索高亮要点 × 才清。`参考 tabs/ModelStructureView.tsx:986,1043` `我们 tabs/design/components/structure-canvas/index.vue:269-275`
- 选计算函数时我们会关掉已打开的详情面板；参考只有选哨兵时才关。`参考 tabs/ModelStructureView.tsx:942-943` `我们 tabs/design/components/structure-canvas/index.vue:233-238`
- 输入新搜索词时，参考马上清掉上一次的高亮；我们一直保留，直到重新选中或清空。`参考 tabs/ModelStructureView.tsx:985` `我们 tabs/design/components/structure-canvas/index.vue:409-421`
- 拖动节点时，参考的连线会实时换连接边；我们要松手后才重新选边。`参考 tabs/ModelStructureView.tsx:877` `我们 tabs/design/components/structure-canvas/index.vue:313-317`
- 保存成功后，参考把这批节点吸到重建后的位置，碰撞让位马上能看到；我们有意不重建。`参考 tabs/ModelStructureView.tsx:564-579` `我们 tabs/design/components/structure-canvas/index.vue:105-108`
- 待确认：参考按角色只读，viewer/custom 不能拖，状态条显示「只读模式，不可调整布局」。我们谁都能拖，console 有没有对应角色还要确认。`参考 tabs/ModelStructureView.tsx:491-492,962-965,1044` `我们 tabs/design/components/structure-canvas/index.vue:471`

**C 数据与状态**
- 加载失败只剩一种：「结构图谱加载失败」加后端原文。参考分两种，都带「重新加载」：发布快照读取失败是红色，动态哨兵读取失败是黄色。参考还会在 isCurrentRelease、workspaceMode、editable 不符合时也按读取失败处理，我们不检查这三个字段。`参考 tabs/ModelStructureView.tsx:1161-1173` `我们 tabs/design/index.vue:49-65,108-119`
- 哨兵状态口径不同。参考的内置哨兵只有「已启用/已停用」，动态哨兵另有「版本不兼容/待试跑」。我们改成「在线/影子运行/已停用」，shadow 和 muted 都算影子运行。`参考 tabs/SentinelDetailPanel.tsx:65-71、tabs/ModelStructureView.tsx:824-833` `我们 tabs/design/sentinel-detail.ts:16-24`
- 换发布版本时，参考会把函数和哨兵的高亮一起清掉；我们只清了详情和搜索，静默换版后旧的依赖高亮和摘要条还留着。`参考 tabs/ModelStructureView.tsx:552-562` `我们 tabs/design/components/structure-canvas/index.vue:142-146`
- 业务模型只在第一次打开时取一次数，之后再打开不刷新；参考每次打开都重新查。`参考 tabs/BusinessModelDialog.tsx:154-170` `我们 tabs/design/components/business-model-modal/index.vue:58-60`
- 待确认：业务模型取数口径不同。参考取绑定该本体、最近更新的业务澄清会话的实时画布。我们后端取最新草稿的 semantic.canvas，没有草稿就取当前发布，是冻结的快照。`参考 tabs/BusinessModelDialog.tsx:154-170` `我们 console/src/http/ontology/workspace.ts:63-65（AgentOS ontology/workspace.py:258-279）`
- 哨兵 Skill 下载的文件名：参考是「{本体名}-{哨兵显示名}.zip」，我们用后端给的「{哨兵 name}.zip」；画布拿到的 ontologyName 没有用上。`参考 tabs/SentinelDetailPanel.tsx:77-79` `我们 tabs/design/components/sentinel-panel/index.vue:42-46、tabs/design/components/structure-canvas/index.vue:52,536-542`
- [已知取舍8] 没有发布版本时，不发请求，直接显示「当前发布版还没有对象实体」；后端回 current_release_missing 时也走这个空态。`参考 tabs/ModelStructureView.tsx:1174` `我们 tabs/design/index.vue:41-47,64,121-127`

**D 文案与视觉**
- 对象节点卡片：参考副行写「N 个属性 · M 个动作」，并注明画布上不显示英文技术名。我们显示的是英文技术名加「主键 xxx」。`参考 tabs/StructureGraphElements.tsx:77-78、tabs/structureGraphModel.ts:644` `我们 tabs/design/components/structure-node/index.vue:52-59、tabs/design/structure-graph.ts:522-523`
- 函数和哨兵选择器只列显示名。参考还有：英文技术名和描述；元信息，函数是「校验表达式/派生表达式 · 未启用」，哨兵是「状态 · 定时扫描/变更触发/规则触发」；「公共哨兵/动态哨兵」徽标；头部总数和分类计数。我们写了 isFunctionDisabled 但没用上。`参考 tabs/ModelStructureView.tsx:186-332,809-836` `我们 tabs/design/components/structure-canvas/index.vue:166-167,436-457、tabs/design/structure-graph.ts:815`
- 画布状态条少了「发布版 vX」和「发布快照 · 结构只读」两项。`参考 tabs/ModelStructureView.tsx:1089-1097` `我们 tabs/design/components/structure-canvas/index.vue:499-518`
- 搜索候选：参考每项有全称类型标签、英文技术名和上下文，没结果时显示「当前 L{n} 视角没有匹配项」，没输入时不弹。我们的类型是简写，没有技术名，没输入就弹「输入名称开始搜索」，没结果显示「没有匹配的元素」。`参考 tabs/ModelStructureView.tsx:50-52,987-990` `我们 tabs/design/components/structure-canvas/index.vue:423-433、tabs/design/structure-graph.ts:761-766`
- 元素详情字段：
  - 去掉了「类型」行。
  - 关系：「方向」改成「两端」；基数被译成「一对多」等，参考原样显示。
  - 属性：「是否必填」改成「必填」；来源后面多了 (computed)/(stored)；没有函数时整行「计算函数」不显示。
  - 动作：「人工审批 需要/不需要」改成「需审批 是/否」。
  - `参考 tabs/ModelStructureView.tsx:342-412` `我们 tabs/design/components/element-panel/index.vue:125-178,240-339`
- 哨兵处置动作：参考用文字标「需人工审批/无需审批/当前发布快照中不可用」，不可用的整行黄底，参数前有「参数绑定：」，空态是「无处置动作（命中仅记录触发日志）」。我们只有图标加悬停提示，「无需审批」不标，参数没有前缀，空态是「命中仅记录，不执行动作」。`参考 tabs/SentinelDetailPanel.tsx:183-211` `我们 tabs/design/components/sentinel-panel/index.vue:146-164`
- 哨兵面板文案：
  - 去掉了「类型」行；来源从标题副行挪成单独一行。
  - 绑定过滤少了「过滤」前缀；空绑定从「无绑定」改成「无」。
  - and/or 被译成「全部满足（and）」；主别名为空时整行隐藏，参考显示「—」。
  - 条件行和触发语义的句子被缩短。
  - `参考 tabs/SentinelDetailPanel.tsx:99,106,122-131,174-178、tabs/sentinelDetailModel.ts:14-19,94` `我们 tabs/design/components/sentinel-panel/index.vue:64,79-95,133-141、tabs/design/sentinel-detail.ts:30-35,97`
- 业务文档弹窗：
  - 标题：参考是本体名加「发布版本 vX」徽章；我们用文档标题，徽章只有版本号。
  - 名称：参考统一叫「需求文档」，下载名「需求文档.md」；我们叫「业务文档」。
  - 目录栏：参考左侧目录一直在，含「加载中…」和「本文档没有小节标题…」两种提示；我们在加载、空、错误或没有小节时整栏隐藏。
  - `参考 tabs/StructureDocDialog.tsx:112-115,167-216,246-270` `我们 tabs/design/components/doc-modal/index.vue:28,104-141`
- 业务模型弹窗：
  - 缺右上角「来源：业务澄清会话「…」」。
  - 空态时左侧目录栏不保留。
  - 模型没有结构化字段时我们留空，参考有提示。
  - 详情副标题里多了英文技术名。
  - `参考 tabs/BusinessModelDialog.tsx:138-142,249-262` `我们 tabs/design/components/business-model-modal/index.vue:78,102-119`
- 选择器占位：「计算函数 · 查看使用关系」「哨兵规则 · 查看覆盖范围」改成了「计算函数」「哨兵」；空态「当前发布版暂无…」换成了组件默认文案。`参考 tabs/ModelStructureView.tsx:259,319-323` `我们 tabs/design/components/structure-canvas/index.vue:440,451`
- 「L1 结构概览/L2 结构展开」缩成「L1 概览/L2 展开」；L1 搜索占位「搜索对象实体或实体关系」改成「搜索对象或关系」。`参考 tabs/ModelStructureView.tsx:980,985` `我们 tabs/design/components/structure-canvas/index.vue:64-67,418`
- 保存失败：参考写「保存失败：原因 · 点击重试」，404 时单独写「发布版本已更新，已刷新」，悬停显示错误码。我们写「保存失败（状态码）：原因 · 点击重试」。`参考 tabs/ModelStructureView.tsx:1059-1070` `我们 tabs/design/components/structure-canvas/index.vue:178-182,503-512`
- 依赖摘要没结果时，「没有找到直接使用节点」改成了「没有找到直接依赖的元素」。`参考 tabs/ModelStructureView.tsx:1102` `我们 tabs/design/components/structure-canvas/index.vue:522`
- 窄屏工具条：参考横向滚动，右缘有渐变提示；我们直接换行。`参考 tabs/ModelStructureView.tsx:969-1015` `我们 tabs/design/components/structure-canvas/index.module.css:11-17`
- [已知取舍1] 去掉了动画分段控件、品牌色的文档/模型按钮、节点的浮起阴影和玻璃面板；加载从转圈加文案改成骨架屏。`参考 tabs/ModelStructureView.tsx:114-175,1017-1027,1160、tabs/StructureGraphElements.tsx:58-65` `我们 tabs/design/components/structure-canvas/index.vue:397-407,461-462、tabs/design/index.vue:97-106`
- [已知取舍2] 去掉了画布操作提示「左键拖节点 · 拖空白平移 · 滚轮缩放」和「拖动后自动保存布局」。`参考 tabs/ModelStructureView.tsx:1106-1112、tabs/saveStatus.ts:31` `我们 tabs/design/save-status.ts:22`
- [已知取舍2] 去掉了选择器说明句、哨兵分区副标题、Skill 导出脚注、文档和模型的目录副标题，以及加载和空态里的说明句。`参考 tabs/ModelStructureView.tsx:202,276-279、tabs/SentinelDetailPanel.tsx:112,146,164,184,228-231、tabs/StructureDocDialog.tsx:170,243,251,260,268、tabs/BusinessModelDialog.tsx:213-215,290-292` `我们 无`
- [已知取舍6] 业务文档里的 mermaid 按代码块显示。`参考 tabs/StructureDocDialog.tsx:31-41` `我们 tabs/design/components/doc-modal/index.vue:30-33`

**E 我们多出来的**
- 对象详情多了「关系」「依赖的函数」「依赖的哨兵」三组；点函数或哨兵会切到 L2 并高亮。`参考 无` `我们 tabs/design/components/element-panel/index.vue:180-236、tabs/design/structure-graph.ts:902-924`
- 详情面板里可以跳转：点属性、关系、动作、所属对象或两端，会换到对应详情并聚焦节点。`参考 无` `我们 tabs/design/components/element-panel/index.vue:152-158,185,198,246-248,295,326、tabs/design/components/structure-canvas/index.vue:277-281`
- 动作详情：参考只有参数和规则的计数，我们展开成参数表和规则列表。关系属性改成表格；属性详情多了「数据字段」。`参考 tabs/ModelStructureView.tsx:388,401,411` `我们 tabs/design/components/element-panel/index.vue:264-286,313-316,340-372`
- 哨兵状态加了彩色圆点。`参考 无` `我们 tabs/design/components/sentinel-panel/index.vue:72-78、tabs/design/components/element-panel/index.vue:228-231`
- 切回标签时静默核对发布版本；current_release_id 变了自动重载；切走标签时立即保存还没存的布局。`参考 无` `我们 tabs/design/index.vue:71-92、tabs/design/components/structure-canvas/index.vue:356-381`
- 哨兵关系链显示关系名。参考拿对象名去查关系 id，实际显示出来的是 id。`参考 tabs/SentinelDetailPanel.tsx:138` `我们 tabs/design/components/sentinel-panel/index.vue:33-36,101`
- 内置哨兵和动态哨兵合并时按 id 去重，同 id 以内置的为准；参考不去重。`参考 tabs/ModelStructureView.tsx:1175-1180` `我们 tabs/design/structure-graph.ts:741-748`

本块合计 44 条：A 1，B 11，C 7，D 18，E 7。

#### 数据映射

**A 功能缺失或入口断**
- 血缘弹窗里没有「前往图谱页创建草稿」按钮。参考每种状态下都有，这是去草稿改映射的唯一入口；我们只写了一句「需在草稿版本中进行」。`参考 mapping/DataMappingOverview.tsx:510,1010` `我们 tabs/data-mapping/components/lineage-modal/index.vue:144,248-261`
- 标签顶部缺「查看字段级映射」主按钮（打开映射工作台，不定位到某一项）。现在只剩详情页头的工作台图标。`参考 mapping/DataMappingOverview.tsx:716-720,857-859` `我们 无`
- 全景画布的节点不能拖，也不会按本体在 localStorage 里记住拖后的位置。`参考 mapping/MappingChainPanorama.tsx:58-69,222,389-396` `我们 tabs/data-mapping/components/chain-panorama/index.vue:46,152`
- 全景画布缺两列的列头「来源数据资产 N」「本体元素 N」。`参考 mapping/MappingChainPanorama.tsx:129-136,275-284` `我们 无`
- 血缘弹窗缺「来源数据平均质量 X%」这一行。`参考 mapping/DataMappingOverview.tsx:330-336,436` `我们 无`
- 数据集被拒绝时，参考在该行下面写明「当前版本已被拒绝…不可预览与重新灌入」；我们只在预览按钮的悬停提示里说了一句。`参考 mapping/DataMappingOverview.tsx:430-432` `我们 tabs/data-mapping/components/lineage-modal/index.vue:180`
- 待确认：来源数据资产行缺「在数据管理中查看」链接（#/data/structured?dataset=id）。console 现在没有数据管理页。`参考 mapping/DataMappingOverview.tsx:423-428` `我们 无`

**B 交互或行为不同**
- 重新灌入的流程不同。参考点「确认灌入」后确认框马上关，弹窗里的按钮变成「正在灌入…」，成功或失败都留在弹窗里显示。我们确认框一直开着转圈，结果用 toast 提示。`参考 mapping/DataMappingOverview.tsx:443-478,721-745,1028-1032` `我们 tabs/data-mapping/components/lineage-modal/index.vue:94-118,264-274`
- 跳实例数据和本体结构：参考是链接加 push，能新标签打开，也能后退。我们是按钮加 replace，后退回不到映射标签。`参考 mapping/DataMappingOverview.tsx:751-753,954-963,982` `我们 tabs/data-mapping/index.vue:239-245,426-432、tabs/data-mapping/components/lineage-modal/index.vue:77-79`
- 「查看字段映射」：参考在弹窗头常驻一个工作台图标，「下一步」区的按钮在「未配置」时隐藏。我们只有底部一个按钮，任何状态都显示。`参考 mapping/DataMappingOverview.tsx:355,507-509` `我们 tabs/data-mapping/components/lineage-modal/index.vue:253-259`
- 全景高亮：参考只有点了节点才高亮上下游，地址栏带过来的选中项只高亮它自己。我们对地址栏带来的选中项也高亮整条链路。`参考 mapping/MappingChainPanorama.tsx:286,346-348` `我们 tabs/data-mapping/components/chain-panorama/index.vue:106-109,208-210`
- 全景滚轮：参考在画布上滚轮是缩放，不滚页面；我们关了滚轮缩放，滚轮用来滚页面。`参考 mapping/MappingChainPanorama.tsx:382-387` `我们 tabs/data-mapping/components/chain-panorama/index.vue:55-59`
- 数据预览翻页时，参考保留旧数据，角落显示「正在切换页面」；我们每次翻页都整表换成骨架屏。`参考 mapping/DataMappingOverview.tsx:236,261` `我们 tabs/data-mapping/components/dataset-preview-modal/index.vue:105-108`
- 待确认：参考的清单行能用 Enter 或空格打开血缘弹窗；我们用的是 UTable 的 @select，键盘能不能触发还没确认。`参考 mapping/DataMappingOverview.tsx:924-937` `我们 tabs/data-mapping/index.vue:388`

**C 数据与状态**
- 关系映射的「已灌入 vN」永远显示不出来。参考按边、源、目标三种角色读 `__applied_edge/source/target_version_id__`。我们这里恒为 null，因为后端只给对象映射回填了 `__applied_dataset_version_id__`。`参考 mapping/mapping-review.ts:49-64、mapping/DataMappingOverview.tsx:659-666` `我们 tabs/data-mapping/mapping-model.ts:513-514`
- 血缘弹窗的实例链接：参考只要实例数大于 0 就给链接，等于 0 时写「0 条实例」。我们还要求映射存在，否则一律写「暂无产出实例」，所以没配映射但有实例的元素跳不到实例数据。`参考 mapping/DataMappingOverview.tsx:365-376` `我们 tabs/data-mapping/components/lineage-modal/index.vue:139-142`
- 只有审核异常、没有别的问题时，参考标题是「数据链路已连通，但 N 个来源数据集审核状态异常」；我们只剩「审核异常 N」，图标还是警告。`参考 mapping/DataMappingOverview.tsx:747-797` `我们 tabs/data-mapping/index.vue:179-185`
- 待确认：数据预览接口。参考成品数据集走 `/curated/{id}/preview`，人工数据集走 `/datasets/{id}/preview`，我们都走后者。接口返回的列为空时，参考会改用 schema 里的列名，我们没有。`参考 mapping/DataMappingOverview.tsx:179-192` `我们 tabs/data-mapping/components/dataset-preview-modal/index.vue:61-65`
- 待确认：对象映射怎么对应到对象类型。参考用 target_object_type_id 或后端给的 resolved_object_type.id；我们用 target_object_type_id 或按 entity_class 同名匹配。`参考 mapping/mapping-data.ts:187-189` `我们 tabs/data-mapping/mapping-model.ts:381-385`
- 「字段已连接」少了「m / t 个字段」的绝对数。`参考 mapping/DataMappingOverview.tsx:834` `我们 tabs/data-mapping/index.vue:329-333`
- 加载失败时，参考固定写「映射状态加载失败，请稍后重试。」；我们直接把接口原始报错当标题。`参考 mapping/DataMappingOverview.tsx:802-816` `我们 tabs/data-mapping/index.vue:149,309-316`
- 本体字段总数为 0 时，参考进度条画满，我们画 0。我们还按完成度分了三种颜色，参考只用一种主色。`参考 mapping/DataMappingOverview.tsx:950` `我们 tabs/data-mapping/index.vue:285-292`
- [已知取舍8] 没有发布版本时不发请求，直接当空发布展示。`参考 mapping/mapping-data.ts:206-214` `我们 tabs/data-mapping/index.vue:92-96`

**D 文案与视觉**
- 汇总区：参考是标题加常显说明，再加四个 KPI（可用链路、字段已连接、实例已产出、来源数据资产）。我们把「可用链路」并进标题写成「x/y 链路可用」，问题明细放进悬停提示，KPI 名改成「实例」「数据资产」，「N 个本体元素需要处理」这句结论没了。只有常显说明的删除属于取舍2。`参考 mapping/DataMappingOverview.tsx:785-797,821-846` `我们 tabs/data-mapping/index.vue:320-342`
- 状态配色：参考「字段类型风险」和「字段待补齐」同为警告色。我们「字段类型风险」用错误色，「暂无实例数据」用 info 色，色块徽标也改成了圆点；全景节点的徽标配色同样不一致。`参考 mapping/mapping-overview.css:212-216、mapping/MappingChainPanorama.tsx:87-94` `我们 tabs/data-mapping/mapping-model.ts:126-133`
- 血缘弹窗头部：参考标题旁有状态徽标，副标题以「· 数据血缘详情」结尾；我们把状态挪到了底部。`参考 mapping/DataMappingOverview.tsx:351-353` `我们 tabs/data-mapping/components/lineage-modal/index.vue:124-125,250-252`
- 「下一步」的长文案被压成短句，小标题也去掉了；实例说明「可供实例查询、业务探索与治理规则使用」缩成「可供实例查询与治理规则使用」。`参考 mapping/DataMappingOverview.tsx:337-344,376,504-505` `我们 tabs/data-mapping/mapping-model.ts:104-111、tabs/data-mapping/components/lineage-modal/index.vue:140`
- 灌入确认：参考写出元素名「重写「{name}」的对象与关系实例」，我们写的是「该对象」。`参考 mapping/DataMappingOverview.tsx:1022` `我们 tabs/data-mapping/components/lineage-modal/index.vue:267`
- 数据预览：参考表头下有原列名，单元格悬停看完整值，头部有审核徽标，分页是「每页 N 行」「第 p / P 页」。这些我们都没有，分页换成了 ResourcePagination。`参考 mapping/DataMappingOverview.tsx:229-230,245-254,264-281` `我们 tabs/data-mapping/components/dataset-preview-modal/index.vue:32-35,86-92,100,131-139`
- 待确认：元素列第二行，参考常显「对象实体 · technicalName」，我们只放在悬停提示里。技术名算不算取舍2要删的副文字，需要你定。`参考 mapping/DataMappingOverview.tsx:939-942` `我们 tabs/data-mapping/index.vue:390-399`
- 数据来源列：只有一个数据集时，参考第二行写「成品数据集」或「人工数据集」，我们不写。没有数据集时，参考在「—」下面写原因，我们只放在悬停提示里。`参考 mapping/DataMappingOverview.tsx:943-947` `我们 tabs/data-mapping/index.vue:402-411`
- 字段对照：类型缺失时参考补「来源字段」「本体字段」占位，我们留空；待连接字段参考是一个个标签，我们用顿号连成一句。`参考 mapping/DataMappingOverview.tsx:489-500` `我们 tabs/data-mapping/components/lineage-modal/index.vue:224-243`
- 视图切换「映射清单」「全景画布」（带图标）缩成了「清单」「全景」。`参考 mapping/DataMappingOverview.tsx:849-856` `我们 tabs/data-mapping/index.vue:187-190`
- 清单行尾没有右箭头，实例数后面没有「条」。`参考 mapping/DataMappingOverview.tsx:963-965,971` `我们 tabs/data-mapping/index.vue:425-435`
- 窄屏：参考在 700px 以下把清单改成两行版式，隐藏来源列和实例列；我们表格最小宽 760px，窄屏横向滚动。`参考 mapping/mapping-overview.css:400-425` `我们 tabs/data-mapping/index.vue:387`
- 全景画布高度：参考固定为 clamp(440px, 100dvh − 300px, 880px)；我们按节点数算一个 320～1000 的最小高度，再撑满剩余空间。`参考 mapping/mapping-overview.css:122、mapping/MappingChainPanorama.tsx:356-360` `我们 tabs/data-mapping/components/chain-panorama/index.vue:92`
- [已知取舍1] 参考整个标签是一张卡，汇总区做卡头，数字有滚动动画，「全部可用」时图标脉冲；我们汇总区在卡外，表格单独一张卡，没有动画。`参考 mapping/DataMappingOverview.tsx:818-847、mapping/mapping-overview.css:55-66,89-98` `我们 tabs/data-mapping/index.vue:319-355,381`
- [已知取舍2] 清单上方的「映射结果清单」和副标题都去掉了。副标题属于取舍2，标题本身不属于。`参考 mapping/DataMappingOverview.tsx:894-898` `我们 无`
- [已知取舍6] 全景连线没有流动粒子，也没有悬停时静止的处理。`参考 mapping/MappingChainPanorama.tsx:147-189,326` `我们 tabs/data-mapping/components/chain-edge/index.vue:13-21`

**E 我们多出来的**
- 搜索框有清空按钮。`参考 无` `我们 tabs/data-mapping/index.vue:375-377`
- 搜不到时的空态多了「没有匹配「xxx」…」和「清除筛选」按钮。`参考 无` `我们 tabs/data-mapping/index.vue:462-473`
- 状态列和审核徽标悬停时显示详情和原因（参考只在弹窗里显示）。`参考 无` `我们 tabs/data-mapping/index.vue:405-407,438-443`
- 灌入按钮和类型风险图标都有悬停提示。`参考 无` `我们 tabs/data-mapping/components/lineage-modal/index.vue:201,232-235`
- 数据预览分页多了跳页输入框和「N条/页」选择器。`参考 无` `我们 tabs/data-mapping/components/dataset-preview-modal/index.vue:131-139`

本块合计 44 条：A 7，B 7，C 9，D 16，E 5。

#### 实例数据

**A 功能缺失或入口断**
- [已知取舍8] 没有发布版本时，参考整页空态带「查看版本演进」按钮，能打开版本弹窗。我们当空发布展示，表格区只给「查看本体结构」，进版本弹窗的入口没了：`openVersions` 声明了，但没有地方触发。`参考 tabs/FormalInstancesView.tsx:373-393` `我们 tabs/data/index.vue:52,139-143,519-527`
- 表格上方的汇总条（InstanceSummaryBar）整条没有：对象/关系实例数、各来源条数、「当前发布 vX 的当前态投影」。`参考 tabs/InstanceSummaryBar.tsx:20-46、tabs/FormalInstancesView.tsx:595-597` `我们 无`
- 历史实例横幅在 recommended_action 为 publish_draft 时，参考给「查看数据映射」跳转；我们没有这个分支，全仓都没用到 recommended_action。`参考 tabs/FormalInstancesView.tsx:641-647` `我们 tabs/data/index.vue:445-454`
- 4 张 KPI 卡在参考里可以点，点了滚到实例浏览器；我们的不能点。`参考 tabs/InstanceOverviewSection.tsx:24-28,105-117` `我们 tabs/data/components/overview-section/index.vue:64-69`
- 在类型画像里点某个取值过滤后，参考显示「已过滤：xx（再次点击条形可取消）」。这是操作反馈，不在取舍2里；我们没有。`参考 tabs/InstanceTypeProfileSection.tsx:174-178` `我们 tabs/data/components/type-profile/index.vue:114-127`
- 待确认：关联数据集弹层里缺「在数据资产湖中查看」跳转。console 没有数据资产湖，算不算取舍需要你定。`参考 tabs/FormalInstancesView.tsx:947-953,1028-1038` `我们 tabs/data/components/dataset-popover/index.vue:4`

**B 交互或行为不同**
- 单元格：参考显示完整值，可换行，对象值是缩进的多行 JSON，最宽 30rem。我们单行截断在 280px，只能悬停看。关系行没有抽屉，长值在页面上读不全。`参考 tabs/InstanceValueText.tsx:4-39` `我们 tabs/data/components/instance-value/index.vue:42-49、tabs/data/instance-format.ts:58`
- 分页：参考有「每页 N 条」、上一页/下一页、可输入的页码（回车或失焦跳转，自动夹到合法范围），取数时禁用翻页。我们用页码列表，不能输入跳页，取数时也不禁用。`参考 tabs/FormalInstancesView.tsx:353-362,744-792` `我们 tabs/data/index.vue:557-566`
- 归属失败：参考把错误显示在横幅里，确认框不关。我们弹 toast，遇到 legacy_projection_changed 等错误码时关掉弹窗并刷新。`参考 tabs/FormalInstancesView.tsx:625-629` `我们 tabs/data/index.vue:368-374`
- 归属按钮：参考只给 admin 看；我们对所有人显示，后端 adopt-legacy 也不检查角色。`参考 tabs/FormalInstancesView.tsx:120,631` `我们 tabs/data/index.vue:453`
- 点来源构成的扇区或图例：参考只切换来源过滤（看关系类型时请求不带来源，但筛选标签照样显示）；我们会先切到第一个有实例的对象类型再过滤。`参考 tabs/FormalInstancesView.tsx:224,323-327` `我们 tabs/data/index.vue:277-287`
- 再点一次当前已选的类型：参考会重置页码、搜索和过滤；我们直接忽略。`参考 tabs/FormalInstancesView.tsx:276-284` `我们 tabs/data/index.vue:262-265`
- 创建/更新时间列：参考显示绝对时间 YYYY-MM-DD HH:mm:ss；我们 7 天内显示「x 小时前」这类相对时间。`参考 tabs/FormalInstancesView.tsx:1248-1249,1286-1290` `我们 tabs/data/components/instance-table/index.vue:148-153`
- 归属成功：参考提示「已归属到当前发布版本 vX，实例目录已刷新。」，并让数据映射里的实例数一起刷新；我们提示归属了多少条，然后刷新本页。`参考 tabs/FormalInstancesView.tsx:160-169` `我们 tabs/data/index.vue:359-367`

**C 数据与状态**
- 「没有匹配」的判断：参考只看搜索词，只有过滤时空表仍显示「该类型还没有实例数据」，「清除查询条件」也只清搜索词。我们搜索词或过滤有一个就算，清除时一起清。`参考 tabs/FormalInstancesView.tsx:684-705` `我们 tabs/data/index.vue:122,319-322,531-542`
- 历史实例横幅：参考按能否归属分两种。能归属用警告色，标题「检测到可安全归属的历史实例」；不能归属用信息色，标题「检测到尚未进入当前发布版本的运行数据」；正文写对象和关系各多少条。我们统一用警告色，标题只有总数，正文只有阻塞原因。`参考 tabs/FormalInstancesView.tsx:599-624` `我们 tabs/data/index.vue:445-454`
- 类型画像里没有可画像的字段时，参考显示「该类型暂无可画像的字段取值」，我们什么都不显示。`参考 tabs/InstanceTypeProfileSection.tsx:144-148` `我们 无`
- 类型分布：参考只取有实例的前 8 类，其余不显示；我们超过 8 类时把剩下的并成灰色「其他 N 类」，不能点。`参考 tabs/InstanceOverviewSection.tsx:90-93` `我们 tabs/data/instance-browser.ts:211-219`
- 来源构成：参考列出全部来源，图例显示条数；我们超过 8 个合并成「其他」，图例显示百分比。`参考 tabs/InstanceOverviewSection.tsx:80-86,167-183` `我们 tabs/data/instance-browser.ts:229-235、tabs/data/components/overview-section/index.vue:44-48,113`
- 抽屉标题取哪个值：参考依次取主键值、name/title/label/displayName、外部 ID、id；我们先找名称类属性，再取主键值、外部 ID、id。`参考 tabs/InstanceDetailDrawer.tsx:36-53` `我们 tabs/data/instance-format.ts:141-155`
- 数值字段：参考的最小/平均/最大和直方图区间都取整；我们保留两位小数。`参考 tabs/InstanceTypeProfileSection.tsx:192-201、tabs/instanceStatsFormat.ts:272-273` `我们 tabs/data/instance-format.ts:31-34、tabs/data/chart-options.ts:187`
- 日期字段：参考每个字段一张卡，显示原始的最早到最晚和覆盖率；我们合成一张「日期范围」卡，不显示覆盖率。`参考 tabs/InstanceTypeProfileSection.tsx:216-233` `我们 tabs/data/components/type-profile/index.vue:144-154`
- 概览接口失败时，参考「近 7 天活跃」显示 0，活动图照样画出空坐标轴；我们 KPI 显示「—」，活动图换成「暂无运行数据」。`参考 tabs/InstanceOverviewSection.tsx:94-100,192-197` `我们 tabs/data/components/overview-section/index.vue:35,125-126`
- 空表时参考仍显示页脚「暂无记录」和分页；我们没有数据时不显示页脚。`参考 tabs/FormalInstancesView.tsx:735-737` `我们 tabs/data/index.vue:555`

**D 文案与视觉**
- 表头：参考每列两行。第一行是中文名加主键/非空/派生/运行字段徽标，第二行是等宽的「name · type」；系统列有「系统」徽标。我们只有中文名加小图标，「name · type」只在悬停时出现，系统列和运行字段都不标。`参考 tabs/FormalInstancesView.tsx:1093-1129,1187-1211` `我们 tabs/data/components/instance-table/index.vue:46-63,90-103`
- 历史实例：
  - 横幅位置：参考在表格区，我们放在整页顶部。
  - 按钮：「安全归属到 vX」改成「归属到当前发布」，也没有进行中的「正在修复…」。
  - 确认框：标题和按钮里的「确认」「安全」去掉了；说明里删了「连同可验证事实」和「写入审计日志」。
  - `参考 tabs/FormalInstancesView.tsx:599-650,808-816` `我们 tabs/data/index.vue:445-454,592-597`
- 目录：参考标题是「实体模型目录」加「已发布」徽标，每个类型第二行显示英文编码；我们标题是「目录」加「当前发布 vX」，每项只有一行名称。`参考 tabs/FormalInstancesView.tsx:433-443,455-484,917-920` `我们 tabs/data/index.vue:460-468、tabs/data/components/type-catalog/index.vue:39-71,99-105`
- 来源：参考在表格和抽屉里都用按来源着色的标签；我们是纯文本。`参考 tabs/InstanceValueText.tsx:42-58` `我们 tabs/data/components/instance-table/index.vue:145-147、tabs/data/components/instance-drawer/index.vue:89`
- 画像名片：参考原样显示类型图标（emoji）加类型色底，名称旁有编码、「共 N 条」、「分布基于 2 万条采样」和一排来源标签。我们只认 `i-` 开头的图标，不是就用默认图标，内容改成了键值行。`参考 tabs/InstanceTypeProfileSection.tsx:71-112` `我们 tabs/data/components/type-profile/index.vue:38,66-97`
- 字段卡：参考标题是「{字段} · 值分布」或「{字段} · 数值范围」，加「覆盖率 N%」，悬停写「X：N 条 · 点击筛选」。我们标题只有字段名加「覆盖 N%」，悬停统一是「{b}：{c} 条」。`参考 tabs/InstanceTypeProfileSection.tsx:153-154,185-186、tabs/instanceStatsFormat.ts:260-265` `我们 tabs/data/components/type-profile/index.vue:115-133、tabs/data/chart-options.ts:161`
- 数据集弹层：参考有「关联数据集 + N 个」标题栏，可用性用图标底色区分，类型包括 structured/semi/unstructured，角色原样显示。我们没有标题栏，可用性用圆点加悬停提示，类型只认 curated/manual，角色翻成了中文。`参考 tabs/FormalInstancesView.tsx:940-945,993-1027` `我们 tabs/data/components/dataset-popover/index.vue:11-27,31-53`
- 表格标题旁缺「对象数据集 / 关系数据集」徽标。`参考 tabs/FormalInstancesView.tsx:510-516` `我们 tabs/data/index.vue:477-481`
- 过滤条：参考在表头区，前面有「当前过滤」；我们放在表格卡顶部，没有前缀。`参考 tabs/FormalInstancesView.tsx:564-591` `我们 tabs/data/index.vue:493-506`
- 搜索：占位文字不同（「外部 ID」改成「实例 ID」，「关系端点」改成「端点」）；查询按钮参考是主色，我们是灰色描边，没选类型时还禁用。`参考 tabs/FormalInstancesView.tsx:538,556-561` `我们 tabs/data/index.vue:125,482-489`
- 抽屉文案：
  - 描述「{类型} · 实例详情」只剩类型名。
  - 已删除的事实从「—（已删除）」改成「已移除」。
  - 来源行去掉了「来源:」前缀。
  - 「加载更多（已显示 N 条）」和「正在加载…」都改成了「加载更多」。
  - `参考 tabs/InstanceDetailDrawer.tsx:94,185,197,213` `我们 tabs/data/components/instance-drawer/index.vue:39,146,149,153-161`
- 值格式：纯日期参考是 YYYY/MM/DD，我们是 YYYY-MM-DD；布尔值参考原样显示 true/false，我们显示「是/否」。`参考 tabs/instanceValueDisplay.ts:34,41` `我们 tabs/data/instance-format.ts:58,60,67`
- 类型分布条：参考每条用类型自己的颜色；我们只分对象和关系两种颜色，另加了图例。`参考 tabs/instanceStatsFormat.ts:103-109` `我们 tabs/data/chart-options.ts:17-47`
- 近 7 天活动图：参考「动作成功」是蓝色，没有图例；我们是绿色，带图例。`参考 tabs/instanceStatsFormat.ts:169-173` `我们 tabs/data/chart-options.ts:95-109`
- 来源环形图中间：参考数字下面有「实例总数」，我们只有数字。`参考 tabs/InstanceOverviewSection.tsx:162-165` `我们 tabs/data/components/overview-section/index.vue:97-99`
- 趋势图：标题少了「趋势」两个字；系列名「新增实例 / 更新实例」改成「新增 / 更新」。`参考 tabs/InstanceTypeProfileSection.tsx:131、tabs/instanceStatsFormat.ts:182,193` `我们 tabs/data/components/type-profile/index.vue:108、tabs/data/chart-options.ts:116-117`
- 空态按钮「前往数据映射」改成了「查看数据映射」。`参考 tabs/FormalInstancesView.tsx:702` `我们 tabs/data/index.vue:541`
- [已知取舍1] 加载从转圈加文案（如「正在读取当前发布版本的实例目录…」）改成了骨架屏，和本体结构块的口径一致。`参考 tabs/FormalInstancesView.tsx:364-371,666-669、tabs/InstanceTypeProfileSection.tsx:114-118` `我们 tabs/data/index.vue:421-432,528-530、tabs/data/components/type-profile/index.vue:99-104`
- [已知取舍1] KPI 卡去掉了图标和数字滚动动画。`参考 tabs/InstanceOverviewSection.tsx:18-41` `我们 tabs/data/components/overview-section/index.vue:64-69`
- [已知取舍2] KPI 下面的小字去掉了。其中「覆盖 N 类对象实体/实体关系」是数据，不是说明句，待确认要不要留。`参考 tabs/InstanceOverviewSection.tsx:105-117` `我们 tabs/data/components/overview-section/index.vue:31-36`
- [已知取舍2] 各图表卡的副标题和信息弹层去掉了，字段卡信息弹层里的「去重 N 种」也跟着没了。`参考 tabs/InstanceChartCard.tsx:28-44、tabs/InstanceOverviewSection.tsx:121,143-145,189-190、tabs/InstanceTypeProfileSection.tsx:131-133,153-155,185-187` `我们 tabs/data/components/overview-section/index.vue:73,87,123、tabs/data/components/type-profile/index.vue:108,115-133`
- [已知取舍2] 画像里「分布是该类型全量，不随上方表格过滤变化」这句提示去掉了。`参考 tabs/InstanceTypeProfileSection.tsx:91-95` `我们 tabs/data/components/type-profile/index.vue:10`
- [已知取舍2] 端点表头、事实历史、数据集弹层里的说明小字去掉了。`参考 tabs/FormalInstancesView.tsx:1001,1046,1164、tabs/InstanceDetailDrawer.tsx:143` `我们 tabs/data/components/instance-table/index.vue:109-114、tabs/data/components/instance-drawer/index.vue:120、tabs/data/components/dataset-popover/index.vue:52`
- [已知取舍2] 横向滚动的提示去掉了：右缘渐变和页脚「共 N 列，可横向滚动查看」。`参考 tabs/FormalInstancesView.tsx:718-723,738-742` `我们 tabs/data/index.vue:555-567`

**E 我们多出来的**
- 选中的类型写进地址栏 ?type=，刷新或分享后还停在这个类型。`参考 无` `我们 tabs/data/index.vue:383-409`
- 当前发布版本变了，自动重新加载目录、实例和画像。`参考 无` `我们 tabs/data/index.vue:411-414`
- 数据变少、当前页超出范围时，自动退到最后一页。`参考 无` `我们 tabs/data/index.vue:205-209`
- 抽屉多了「主键」行；类型没有属性时显示「该类型没有属性」。`参考 无` `我们 tabs/data/components/instance-drawer/index.vue:79-82,116`
- 事实「加载更多」失败时保留已加载的内容，可以就地重试。`参考 无` `我们 tabs/data/components/instance-drawer/index.vue:152-161`
- 画像区多了「数据画像」标题；统计数据还没回来时，先用目录里的实例数顶上。`参考 无` `我们 tabs/data/components/type-profile/index.vue:53,81`
- 目录分组可以折叠。`参考 无` `我们 tabs/data/components/type-catalog/index.vue:91-109`
- 来源多了「试跑」，事实类型多了「缺席」的中文名。`参考 无` `我们 tabs/data/instance-format.ts:86,100`

本块合计 56 条：A 6，B 8，C 10，D 24，E 8。

总计 144 条：A 14，B 26，C 26，D 58，E 20。其中已知取舍 17 条，待确认 9 条。

## 附录 3　治理推演、历史版本弹窗（97 条）

**审计范围：** 治理推演页和历史版本弹窗。共 97 条，其中 7 条标了已知取舍，4 条待确认。全部只读，没有改动文件。

**路径约定**
- 参考路径相对 `/Users/xianglei/Documents/develop/code/OpenOntology/frontend/src/pages/ontologies/detail/`；`@/` 指 `frontend/src`。
- 我们的路径相对 `/Users/xianglei/Documents/develop/code/python/console/src/routes/ontology/detail/`；`gov/` = `tabs/governance/`，`vm/` = `components/versions-modal/`。

#### 一、治理推演

**A 功能缺失或入口断**
1. 没有审批权限控制。参考里非管理员的「拒绝」「批准并执行」是禁用的，并提示「你的账号无审批权限（需要管理员）。仍可查看前因后果。」；我们任何人都能裁决（console 有没有管理员角色，待确认）｜参考 tabs/GovernanceTab.tsx:135-136、governance/PendingStoryDialog.tsx:68-95｜我们 gov/components/pending-dialog/index.vue:150-169
2. L1 行的晋升按钮不是常驻的。参考 L1 始终显示「去草稿提升自治等级」，未达标时置灰，并在下方常显晋升条件；我们只在 recommendation=promote 时出按钮，未达标时按钮和条件都没有（buildPromoteReason 写了但没用上）｜参考 governance/OperationsBoard.tsx:98-146,219-229｜我们 gov/components/operations-board/index.vue:171-180、gov/format.ts:175
3. L2 行缺「去草稿降低/调整自治等级」按钮｜参考 OperationsBoard.tsx:230-236｜我们 无
4. L0 行缺「影子观察中」；非 L1 行缺 recommendationReason（降级建议的红字）｜参考 OperationsBoard.tsx:237-243｜我们 无
5. 事实流缺「因果」（caused_by）和「覆盖」（supersedes_id）标记，类型里已经有这两个字段｜参考 governance/FactStream.tsx:95-102｜我们 gov/components/fact-stream/index.vue:96-119
6. 治理工作台标题旁缺「N 项待审批」徽标｜参考 GovernanceTab.tsx:570-574｜我们 operations-board/index.vue:98-101
7. 动作列缺「自动执行 N（失败 M）」，只剩批准/拒绝｜参考 OperationsBoard.tsx:208-211｜我们 operations-board/index.vue:150-152
8. 工作台的待审批条目缺发起时间｜参考 OperationsBoard.tsx:282｜我们 operations-board/index.vue:206-217

**B 交互或行为不同**
1. 从治理页打开历史版本（「在版本草稿中调整」「去草稿…」「去版本草稿创建动作」）时，参考只开弹窗，背后仍是治理页。我们改路由为 `?tab=versions`，背后切成了总览，关掉弹窗后停在总览｜参考 OntologyDetailPage.tsx:79-88,326｜我们 index.vue:37,54-60
2. 裁决失败的反馈不同。参考三处都提示：toast、页头常驻红条、弹窗内「拒绝/批准提交失败：{原因}。请核对待办状态后重试。」；我们只在弹窗里显示原始错误，没有 toast｜参考 GovernanceTab.tsx:445-453,535-540、governance/DecisionDialogs.tsx:110-115,163-168｜我们 gov/index.vue:343-353、pending-dialog/index.vue:146
3. 裁决确认流程不同。参考先关掉故事弹窗，再开独立的批准/拒绝弹窗，取消就全部关闭；我们在同一个弹窗里切步骤，取消会回到故事｜参考 GovernanceTab.tsx:604-642｜我们 pending-dialog/index.vue:40-57,170-186
4. 发布上下文失效时，参考整页报错，用户点「重新加载」才重拉本体；我们收到 release_context_changed 会自动让外壳重拉｜参考 GovernanceTab.tsx:408-412,479-490｜我们 gov/index.vue:79-82

**C 数据与状态**
1. 没有发布版本时，参考显示红框「当前本体没有有效的发布指针。为避免混入草稿数据，治理推演已停止加载。」，不渲染任何内容；我们在同步条上提示后，用空数据渲染了全部区块｜参考 GovernanceTab.tsx:463-469｜我们 gov/index.vue:388-390、gov/use-governance-data.ts:19-21
2. 首屏加载与失败处理不同。参考整页转圈「正在加载当前发布版治理数据…」，任一核心查询失败就整页停止展示；我们按区块各自显示骨架、报错、重试｜参考 GovernanceTab.tsx:471-490｜我们 gov/index.vue:227-241
3. 执行日志没有按当前发布过滤。参考只取 ontology_release_id 为空或等于当前发布的日志；我们全量使用，KPI 迷你图和执行履历会混入旧发布的记录｜参考 GovernanceTab.tsx:248-250｜我们 gov/index.vue:95-97,210-214
4. 「自治动作」KPI 的值：参考是动作总数，我们是「L2 数/总数」｜参考 governance/ExecutionHero.tsx:136｜我们 gov/components/kpi-overview/index.vue:80
5. 链路出图条件不同。参考上游查询就绪就画图；我们要等 10 个查询都有数据才出图，其中任一个失败，整块报错｜参考 GovernanceTab.tsx:557-560｜我们 gov/index.vue:145,239
6. 字段映射节点的口径不同。参考标题是实体类名或数据集名，副标题是「→ 目标类型」或「未绑定对象实体」；我们标题是目标类型，副标题是数据集名，另加字段数｜参考 governance/chainModel.ts:199-211｜我们 gov/chain-model.ts:194-206
7. 关系映射：参考每条一个节点（标题为 relation_type）；我们合成一个「关系映射」节点｜参考 chainModel.ts:216-232｜我们 chain-model.ts:211-224
8. 列头计数：参考等于该列的卡片数；我们「本体实例」列显示的是实例总数｜参考 governance/ChainPanorama.tsx:215｜我们 chain-model.ts:344-352
9. 管道节点：参考副标题含发布状态（status 或「已停用」）；我们只显示引擎和「最近运行失败」｜参考 chainModel.ts:169-172｜我们 chain-model.ts:158-169
10. 执行履历：参考取最近 14 次，未知状态算待审批；我们取 10 次，未知状态算执行中｜参考 governance/storyModel.ts:344-376｜我们 gov/story-model.ts:348-368
11. 效果预演中的 webhook：参考只写「调用外部 Webhook 通知下游系统」；我们显示请求方法和完整 URL｜参考 storyModel.ts:316-318｜我们 story-model.ts:289-291
12. 详情弹窗「最近变化」：参考取 5 条只显示 3 条；我们显示 5 条｜参考 governance/PendingStoryChapters.tsx:165｜我们 pending-dialog/story.vue:131
13. 详情页标签上的待审批角标：参考与治理页共用同一查询，随后台轮询更新；我们只在进页面或外壳刷新时更新｜参考 OntologyDetailPage.tsx:96-103｜我们 index.vue:81-93

**D 文案与视觉**
1. [已知取舍2] 去掉了说明性副文字：工作台、事实流、执行链的副标题，「（草稿变更不会出现在此）」，详情弹窗和批准/拒绝弹窗的描述，事实类型按钮的释义提示｜参考 GovernanceTab.tsx:498,575,590、ChainPanorama.tsx:279、PendingStoryDialog.tsx:53-55、DecisionDialogs.tsx:79-81,156-158、FactStream.tsx:22-29,57｜我们 无
2. [已知取舍1][已知取舍6] 去掉了粒子连线、待审批节点脉冲、在线哨兵的雷达波、等级呼吸光晕、履历点弹入动画｜参考 ChainPanorama.tsx:128-167、governance/governanceNarrative.css:12-33,132-163｜我们 gov/components/chain-panorama/chain-edge.vue:24-50
3. KPI 卡细节行：参考在卡内常显（批准/拒绝明细、影子/停用、自动/人审/影子），以及「全部已处理」「暂无人工决策」「尚未配置哨兵/动作」等空态；我们只在悬停提示里给非空明细，空态文字丢了｜参考 ExecutionHero.tsx:105-144｜我们 kpi-overview/index.vue:51-85,96
4. [已知取舍1] KPI 卡的图标、分色迷你图和「近 7 日」小标题去掉了，统一用单色｜参考 ExecutionHero.tsx:46-53,105-144｜我们 kpi-overview/index.vue:46
5. 同步条文案不同。参考是「正在同步待审批与哨兵状态」「每 12 秒刷新，最多 2 分钟」「同步完成 · 可手动刷新」「最近刷新：HH:mm:ss」；我们是「每 12 秒刷新」「自动同步已结束」「HH:mm 更新」｜参考 GovernanceTab.tsx:459-461,511-522｜我们 gov/index.vue:244-252,400、gov/format.ts:191-194
6. 标题「执行链 · 从数据到动作」改成了「执行链」；链路区和趋势图刷新时缺「同步中」提示｜参考 ChainPanorama.tsx:278-284、ExecutionHero.tsx:66-70｜我们 chain-panorama/index.vue:143、kpi-overview/index.vue:128-139
7. 链路导读：参考在按钮内并排显示标题和原因；我们把原因放进悬停提示。标题「停滞于审批」改成了「停在审批」｜参考 ChainPanorama.tsx:337-347、chainModel.ts:345｜我们 chain-panorama/index.vue:181-191、chain-model.ts:326
8. 链路节点状态：参考用文字徽标（在线、影子、停用、命中、待裁决、自动）；我们用彩色圆点加悬停提示。连线颜色：参考 flow 绿、hit 玫红、auto 灰虚线；我们 flow 用默认边框色、hit 用警告色｜参考 ChainPanorama.tsx:75-80,104-108,172-176｜我们 chain-panorama/chain-node.vue:48-60、chain-edge.vue:24-50
9. 热点实例节点：参考副标题是「待审批目标」，带「命中」徽标；我们副标题是类型名｜参考 chainModel.ts:256-264｜我们 chain-model.ts:241-249
10. 自治等级：参考是三枚带图标的 L0/L1/L2 胶囊加连线；我们是三段色条加等级文字｜参考 OperationsBoard.tsx:42-66｜我们 operations-board/index.vue:160-170
11. 绑定哨兵：参考显示状态文字（在线/影子/停用）和「命中 N」；我们把状态收进圆点的悬停提示，命中只显示数字｜参考 OperationsBoard.tsx:251-260｜我们 operations-board/index.vue:189-197
12. 近期批准率：参考写「(近期次数/晋升门槛 次)」；我们写「近 N 次 · 晋升线 X%」｜参考 OperationsBoard.tsx:305｜我们 operations-board/index.vue:241
13. 执行履历缺「新 → 旧」标注；空态「还没有执行履历」改成了「没有执行履历」｜参考 OperationsBoard.tsx:70,92｜我们 operations-board/index.vue:256
14. 待审批目标的兜底：参考在有实例 id、没有标签时显示 id 前 10 位加「…」；我们退回显示动作名。悬停时的「查看详情」也缺了｜参考 OperationsBoard.tsx:280,283｜我们 operations-board/index.vue:46-51
15. 事实流：时间从绝对时间改成了相对时间；参考的 max-h-96 限高内滚没有了｜参考 FactStream.tsx:66,104｜我们 fact-stream/index.vue:95,118
16. 详情弹窗：标题「待审批详情：X」改成「待审批 · X」；幕标题「第一幕 · 起因」改成「起因」；哨兵徽标「影子(只记录不执行)」改成「影子」｜参考 PendingStoryDialog.tsx:51、PendingStoryChapters.tsx:126,188｜我们 pending-dialog/index.vue:61、story.vue:95,148
17. 确认步骤的目标卡：缺「实例 {id}」一行；参数方面，参考只列前 3 个，我们全列｜参考 DecisionDialogs.tsx:36-43｜我们 pending-dialog/index.vue:110-128

**E 我们多出来的**
1. 各区块独立的加载骨架、错误和重试｜参考 无｜我们 gov/index.vue:227-241
2. 「已被处理」状态：遇到 decision_already_made，或轮询发现条目已消失时，弹窗转为提示并隐藏裁决按钮｜参考 无｜我们 gov/index.vue:319-324,344-350、pending-dialog/index.vue:85-92
3. 发布指针变化时，自动清空并重取数据｜参考 无｜我们 gov/index.vue:361-367
4. KeepAlive 切走时停止轮询，切回时重启｜参考 无｜我们 gov/index.vue:55-77
5. 事实流的来源翻译（sentinel://、import、manual、trial 等），属性名、决策键、关联键翻成中文，link/absence 两类值单独展示｜参考 无｜我们 gov/format.ts:54-81、gov/index.vue:109-126、fact-stream/index.vue:44-56
6. 详情弹窗：属性名中文化；效果预演带旧值（「从 X 改为 Y」）；找不到动作定义时退回日志里的 effects；显示通知渠道｜参考 无｜我们 story-model.ts:230-307、story.vue:47-63
7. 链路新增：管道最近运行失败、数据集待审核/已驳回状态、哨兵近期命中计数、实例枢纽到哨兵的连线、按 trigger_source 反查哨兵｜参考 无｜我们 chain-model.ts:158-177,255-274,296-298
8. 链路画布按容器宽度自适应缩放，矮列竖向居中｜参考 无｜我们 chain-model.ts:401-457
9. KPI 迷你图带读屏描述，决策按 decided_at 归日｜参考 无｜我们 gov/charts.ts:72-97,149-154
10. 裁决成功后通知外壳刷新版本徽章和待审批角标｜参考 无｜我们 gov/index.vue:341

#### 二、历史版本弹窗

**A 功能缺失或入口断**
1. 试跑门禁不通过（409）后，缺「完善映射」按钮（直达该草稿的数据映射）｜参考 tabs/VersionsTab.tsx:637-669｜我们 vm/index.vue:185-190、vm/components/trial-result-modal/index.vue:74
2. [已知取舍3，待确认] 门禁里有 semantic_* 问题时的「去业务澄清补齐」按钮。它和「在线配置」一样跳 /explore，是否同属这条取舍需要你确认｜参考 VersionsTab.tsx:647-659｜我们 无
3. 试跑结果弹窗缺「打开试跑图谱」按钮（试跑通过时直达该版本编辑器）｜参考 VersionsTab.tsx:762-767｜我们 trial-result-modal/index.vue:74
4. 恢复草稿标记：参考在「从历史发布恢复的草稿」的版本号旁显示历史图标，提示「从历史发布 vX 创建的恢复草稿…」；我们没有｜参考 VersionsTab.tsx:440-445,481-489｜我们 vm/index.vue:328-339
5. 版本状态图例（当前发布、历史发布、草稿态、试跑态、已发布的分支）缺失；弹窗里的演化图也没挂图例｜参考 VersionsTab.tsx:681-687｜我们 无（legend.vue 只在总览页用）
6. 试跑动作样本缺「目标与匹配上下文」「动作参数（已脱敏）」两块；每个效果缺「仅预览 · 未提交 / 响应异常：标记为已提交」徽标｜参考 @/components/ontology/TrialActionPlanReview.tsx:157-161,243-252｜我们 components/trial-plan-review/index.vue:112-131
7. 发布前检查的冲突项缺「Fact ID」一行｜参考 VersionsTab.tsx:916-918｜我们 vm/components/release-review-modal/index.vue:190-206

**B 交互或行为不同**
1. 恢复草稿的语义不同。参考从历史发布创建时传 recoveryMode=current_release_trial 和 expectedCurrentReleaseId，以当前发布作为验证基线；我们只传标签和描述，后端把 base_release_id 设为历史发布本身，之后发布前检查会被判为基线过期（base_outdated）｜参考 VersionsTab.tsx:299-316｜我们 vm/components/create-branch-modal/index.vue:47-50、console/src/http/ontology/versions.ts:18-23、AgentOS/ontology/service.py:680
2. 创建分支成功后没有任何反馈。参考会提示「vX 已从完整快照创建，可直接点击节点进入编辑。」，恢复草稿另有提示；我们只刷新树｜参考 VersionsTab.tsx:317-329｜我们 vm/index.vue:379-384
3. 试跑未通过（status=failed）时，参考弹窗照样显示计数和动作计划审查；我们只列错误｜参考 VersionsTab.tsx:747-752｜我们 trial-result-modal/index.vue:56,63
4. 门禁 409 的呈现方式不同。参考在版本弹窗顶部常驻红框，标题「草稿尚未满足转为试跑态的硬性条件」，并提示「仍有 N 项…」；我们弹出一个标题为「试跑结果 · vX」的子弹窗，只列问题｜参考 VersionsTab.tsx:357-367,637-645｜我们 vm/index.vue:185-190、trial-result-modal/index.vue:21-24,46
5. 操作结果反馈：参考在弹窗内用常驻提示条（试跑通过/未通过、发布、删除、失败）；我们改用 toast｜参考 VersionsTab.tsx:629-635｜我们 vm/index.vue:178-189,206-221
6. 版本树滚动：参考只在版本数量变化时滚到底，不打断用户手动滚动；我们每次加载（包括每次写操作之后）都把最后一行滚进视野｜参考 VersionsTab.tsx:238-245｜我们 vm/index.vue:70-72
7. 动作计划默认展开项：参考展开第一个哨兵和所有有错误的哨兵；我们只展开有错误的｜参考 TrialActionPlanReview.tsx:307｜我们 trial-plan-review/index.vue:30

**C 数据与状态**
1. 阻断说明的判断条件不对。参考按 repairable 区分两种说明：「已冻结 → 创建修复分支」和「基线已变化 → 先合并最新发布」。我们按 lifecycle_status==='trial_ready' 判断，而进到这个弹窗的版本都是试跑态，条件恒为真，所以「基线已变化」这句说明永远不会出现｜参考 VersionsTab.tsx:815-819｜我们 release-review-modal/index.vue:88-92
2. 脱敏规则少了几个键。参考的敏感键包含 body、url、endpoint；我们没有，webhook 请求体之类的结构化值会原样显示｜参考 TrialActionPlanReview.tsx:27｜我们 vm/trial-plan.ts:5
3. 效果明细渲染方式不同。参考按类型分别渲染：通知只给渠道和「未投递」；webhook 只给方法、校验范围和「未建立网络连接」；属性更新的原值和计划值并列；关系给出类型、目标和影响条数。我们把整条 effect 转成 JSON｜参考 TrialActionPlanReview.tsx:145-214｜我们 trial-plan-review/index.vue:124-130
4. 动作计划没有展示上限。参考最多显示 20 个哨兵、每个哨兵 25 个样本、每个样本 12 个效果，超出会提示已折叠；我们全部展开｜参考 TrialActionPlanReview.tsx:19-21,274-278,366-372,475-479｜我们 trial-plan-review/index.vue:111-133
5. 映射问题的阻断原因缺「其中 N 个存储属性尚未映射」｜参考 VersionsTab.tsx:811｜我们 release-review-modal/index.vue:84
6. 问题分组展开后内容重复：参考不再逐条列出已用字段标签展示过的属性映射问题；我们字段标签和逐条消息都列｜参考 VersionsTab.tsx:951｜我们 release-review-modal/index.vue:231-234
7. 发布失败文案：参考在门禁变化时归纳为「发布条件在确认过程中发生变化，当前仍有 N 项未满足，请关闭后重新检查。」；我们直接显示错误 message｜参考 VersionsTab.tsx:158-164｜我们 release-review-modal/index.vue:109-111
8. （待确认）试跑态判定：参考要求 trial_ready 且最近一次试跑为 passed；我们只看 trial_ready。后端只在试跑通过时才置 trial_ready，实际应该等价｜参考 VersionsTab.tsx:52｜我们 components/version-tree/index.ts:39
9. （待确认）发布后的刷新范围：参考让总览、结构、映射、实例、治理的缓存全部失效；我们只通知外壳重拉本体，其他 KeepAlive 标签能否刷新取决于各自的监听｜参考 VersionsTab.tsx:262-279,392｜我们 vm/index.vue:82-85,206-210

**D 文案与视觉**
1. [已知取舍2] 去掉了「版本如何从草稿到正式运行」三段式说明卡及其展开/收起（参考用 localStorage 记住），只留「草稿 → 试跑 → 发布」三枚标签；创建分支、删除确认、试跑结果、冲突区和就绪提示里的释义句也去掉或缩短了｜参考 VersionsTab.tsx:585-627,708-722,743,842-844,994,1026｜我们 vm/index.vue:272-278
2. [已知取舍3] 草稿行的「在线配置」按钮｜参考 VersionsTab.tsx:499-501｜我们 无
3. 弹窗标题「本体版本演进」改成了「历史版本」｜参考 OntologyDetailPage.tsx:336｜我们 vm/index.vue:254,266
4. 状态名不同：「历史发布」改成「已归档」，「草稿态」改成「草稿」，「试跑态」改成「试跑」；「已发布的分支」直接写成「已发布为 vX」（参考把版本号放在悬停提示里）｜参考 VersionsTab.tsx:56-82,431-436｜我们 version-tree/index.ts:48-61
5. 版本树区头缺「版本树 · 共 N 个版本」和「当前 vX」徽标｜参考 VersionsTab.tsx:672-680｜我们 无
6. 按钮文案：「转为试跑态」「转为发布态」改成「转为试跑」「转为发布」；「创建修复分支并完善映射」改成「创建修复分支」｜参考 VersionsTab.tsx:497,509,1005｜我们 vm/index.vue:344,354、release-review-modal/index.vue:277
7. 创建弹窗：普通分支的标题「从 vX 创建完整分支」改成「从 vX 创建新版本」，按钮「创建分支」改成「创建版本」；输入框的 placeholder 改成了字段标签｜参考 VersionsTab.tsx:702-704,723-724,730｜我们 create-branch-modal/index.vue:35-38,71-74,83
8. 非叶子节点的删除项：参考文案为「删除此分支（非叶子）」，提示「该版本下仍有分支，只有叶子节点可以删除」；我们只置灰｜参考 VersionsTab.tsx:553-565｜我们 vm/index.vue:238-245
9. 删除确认标题「删除叶子分支 vX」改成了「删除分支 vX？」｜参考 VersionsTab.tsx:1025｜我们 vm/components/delete-branch-modal/index.vue:41
10. 冲突对比标签：参考按资源类型区分（当前正式关系/对象/运行态值，试跑候选关系/对象/值）；我们统一为「当前运行态」「试跑候选」。区标题「当前运行态值 vs 试跑候选值」改成了「运行态冲突 · 当前值 vs 候选值」｜参考 VersionsTab.tsx:840,876-904｜我们 release-review-modal/index.vue:186,197,202
11. 问题分组的副标题（对象实体、实体关系 · 映射 X）：参考放在折叠行标题下面；我们挪进了展开内容｜参考 VersionsTab.tsx:941｜我们 release-review-modal/index.vue:230
12. 试跑结果弹窗：标题「隔离试跑结果」改成「试跑结果 · vX」，并加了一行状态。计数方面，参考原样列出 result.counts 的所有键，我们固定显示四项中文名｜参考 VersionsTab.tsx:742,747-751｜我们 trial-result-modal/index.vue:33-43,46,56
13. version_label 前的书签图标和「自定义分支标签」提示去掉了，变成普通标签｜参考 VersionsTab.tsx:472-480｜我们 vm/index.vue:337
14. 加载失败：参考写「版本树加载失败：…」加「重新加载」按钮；我们显示原始错误加「重试」｜参考 VersionsTab.tsx:415-420｜我们 vm/index.vue:288-291

**E 我们多出来的**
1. [已知取舍7] 版本演化图放在列表上方，点图里的节点会定位到列表行｜参考 无｜我们 vm/index.vue:43-53,296-302
2. `?version=` 深链定位（从总览演化图跳过来）｜参考 无｜我们 index.vue:51-58、vm/index.vue:64-67
3. 版本行里显示版本描述｜参考 无｜我们 vm/index.vue:338
4. 发布前检查弹窗自带加载骨架和失败重试。参考是先算影响分析再开弹窗，失败只给提示｜参考 VersionsTab.tsx:370-377｜我们 release-review-modal/index.vue:36-54,164-172
5. 每行有独立的忙碌态，试跑进行中会锁住其他行的操作。参考用的是全局 isPending，所有「转为试跑态」按钮会一起转圈｜参考 VersionsTab.tsx:496｜我们 vm/index.vue:135,171,348-350
6. 修复分支创建成功后弹 toast。参考不提示，直接跳到映射页｜参考 VersionsTab.tsx:405-411｜我们 vm/index.vue:212-217
7. 写操作后通知外壳刷新版本徽章和待审批角标｜参考 无｜我们 vm/index.vue:82-85
8. 没有当前发布时显示「未发布」｜参考 无｜我们 vm/index.vue:270

**总计：** 97 条。治理推演 52 条（A 8、B 4、C 13、D 17、E 10）；历史版本弹窗 45 条（A 7、B 7、C 9、D 14、E 8）。标注已知取舍 7 条，待确认 4 条（治理 A1，版本 A2、C8、C9）。

## 附录 4　图谱编辑器·建模（91 条）

参考根目录是 `/Users/xianglei/Documents/develop/code/OpenOntology/frontend/src/palantir-graph/`，我们的根目录是 `/Users/xianglei/Documents/develop/code/python/console/src/routes/ontology/graph/`，下文都省略。两边组件都省略 `components/` 前缀。

**A 功能缺失或入口断**
1. 拖线建关系大概率失效（待确认，没实测）：我们目标侧锚点设了 `:is-connectable="false"`。每侧的 source 和 target 锚点位置重合，按 xyflow 的规则距离相等时优先选 target 类型，于是判为不可连。只有松手正好落在目标节点右侧圆点上才能连成。参考 `nodes/ObjectTypeNode.tsx:138-153`；我们 `object-node/index.vue:51-57`（判定逻辑见 `node_modules/@xyflow/system/dist/index.js:2427-2457,2620-2649`）
2. 「创建对象」规则不能编辑属性映射（目标属性、来源类型、值、函数），只能选目标对象。参考 `editors/RuleEditor.tsx:297-417`；我们 `definition-panel/action-form.vue:221-229`
3. 「创建关系」规则缺目标来源（参数 / 新建对象 / 表达式 / 源对象自身）和目标值。参考 `editors/RuleEditor.tsx:480-504`；我们 `definition-panel/action-form.vue:230-238`
4. 「更新属性」规则缺值来源（参数 / 常量 / 表达式）。参考 `editors/RuleEditor.tsx:436-447`；我们 `definition-panel/action-form.vue:239-256`
5. 「调用接口」规则只有 URL，缺请求方法、请求体模板、请求头的增删改。参考 `editors/RuleEditor.tsx:570-669`；我们 `definition-panel/action-form.vue:283-291`
6. 「发送通知」规则缺通知渠道、接收人来源（参数 / 属性 / 常量 / 沿关系），也缺沿关系取收件人时要选的关系和属性。参考 `editors/RuleEditor.tsx:671-754`；我们 `definition-panel/action-form.vue:292-307`
7. 函数参数编辑整块缺失（增删、名称、类型、必填、描述），只读态也看不到参数。参考 `editors/FunctionPanel.tsx:271`、`editors/FunctionParameterEditor.tsx:1-101`；我们 `definition-panel/function-form.vue` 中没有
8. 函数缓存策略缺失（不缓存 / TTL 加秒数）。类型里已经有 `cache_strategy` 字段。参考 `editors/FunctionPanel.tsx:331-361`；我们无（类型见 `src/interfaces/ontology/model.ts:324`）
9. 属性验证规则缺失（最小值、最大值、正则），对象属性和关系属性都没有。参考 `editors/PropertyEditor.tsx:252-324`；我们 `definition-panel/property-table.vue` 中没有
10. 属性的来源字段血缘不显示（数据集和来源列，以及「按属性名推断」标记），编辑态和只读态都没有。参考 `editors/PropertyEditor.tsx:196-205`、`ReadonlyDefinitionPanel.tsx:78-82`；我们无
11. 动作参数不能上移下移，也没有描述字段。参考 `editors/ParameterEditor.tsx:54-61,98-113,169-178`；我们 `definition-panel/action-form.vue:118-180`
12. 规则不能上移下移，也没有描述字段。参考 `editors/RuleEditor.tsx:80-89,176-191,242-251`；我们 `definition-panel/action-form.vue:194-219`
13. 列表面板缺行内操作（删除、动作「执行」、函数「测试」），也缺卡片明细：描述、主键、前 8 个属性及必填、基数、角色、参数、规则启停、返回类型。参考 `panels/ObjectList.tsx:103-158`、`panels/LinkList.tsx:110-176`、`panels/ActionList.tsx:102-173`、`panels/FunctionList.tsx:133-198`；我们 `list-drawer/index.vue:21-59`
14. 保存冲突时没有「强制覆盖」。我们的后端要求 base_revision 必须一致，也不支持强制写入。参考 `Header.tsx:266-272`；我们 `index.vue:339-349`、`AgentOS/ontology/workspace.py:114-123`
15. 工具栏缺「重新加载」（放弃本地修改并从库里重新加载，带确认）。参考 `Toolbar.tsx:69-81,316-325`；我们 `graph-toolbar/index.vue` 中没有
16. 历史发布、归档、试跑态的阶段条缺「返回版本演进」。参考 `GraphWorkspace.tsx:314-317`；我们 `stage-bar/index.vue:40-45`
17. 没有哨兵定义入口：参考的浮动菜单「哨兵引擎」各阶段都能看，草稿态可编辑；我们只在对象面板列出只读的哨兵名。可能和运行时菜单那边的对照重叠。参考 `FloatingMenu.tsx:100-111`、`workspaceCapabilities.ts:66-68`；我们 `definition-panel/object-form.vue:26-29,182-191`
18. 「图数据库视图」入口缺失。参考 `FloatingMenu.tsx:65-75`；我们无
19. [已知取舍1] 「本体助手」帮助文档缺失。参考 `FloatingMenu.tsx:112-122`、`panels/HelpGuide.tsx`；我们无
20. 自动布局缺「从下到上」「从右到左」两个方向，层次布局只有两个固定方向组合。参考 `Toolbar.tsx:252-273`、`utils/layoutAlgorithms.ts:330-335`；我们 `graph-toolbar/index.vue:33-43`、`layout.ts:8`
21. 搜索不匹配属性名（参考会显示「属性命中: xxx」）。参考 `SearchPalette.tsx:43-50`；我们 `search-palette/index.vue:19-63`
22. 布局保存失败时没有「重试」。参考 `Canvas.tsx:501-509`；我们 `stage-bar/index.vue:27-32,46-49`
23. 保存后没有「触发 N 个哨兵」提示（待确认：AgentOS 保存响应里没有这个字段）。参考 `Header.tsx:116-121`；我们无
24. 函数编辑面板缺「测试」按钮。参考这个按钮其实没接通，只会关掉面板；列表里的「测试」是通的。参考 `editors/FunctionPanel.tsx:132-151,371-375`；我们无

**B 交互或行为不同**
1. 右键「删除…」不弹确认，直接级联删除；参考会弹出影响预览。参考 `Canvas.tsx:398-401,411-414`；我们 `graph-canvas/index.vue:330,337`
2. 新建流程：参考打开空白创建表单，点「应用到画布」才生效，可以取消；我们点下去立刻生成默认对象（object_N、新对象 N、自带 id 主键）或默认动作、函数，并选中它。参考 `Toolbar.tsx:92-121`、`editors/ObjectTypePanel.tsx:62-87`；我们 `index.vue:122-142`、`store.ts:311-345`、`model.ts:145-228`
3. 编辑提交方式：参考面板内的修改先缓存，「应用到画布」提交并关闭，关闭面板就放弃；我们每次输入都直接写进结构。参考 `editors/DefinitionPanelShell.tsx:17-44`；我们 `definition-panel/object-form.vue:37-39` 等
4. 工具栏新建：参考是 4 个独立按钮（对象实体 / 实体关系 / 执行动作 / 激活函数）；我们只有一个「+」下拉。参考 `Toolbar.tsx:92-154`；我们 `graph-toolbar/index.vue:20-27,50-56`
5. 从工具栏新建关系：参考在表单里自选源和目标；我们把当前选中对象（没有就取第一个对象）固定为源，只能选目标，而且目标列表排除了源，建不了自环。参考 `editors/LinkTypePanel.tsx:125-151`；我们 `index.vue:130-139`、`connect-dialog/index.vue:26-30,84-87`
6. 新建动作和函数：参考在表单里选关联对象；我们自动绑定选中对象或第一个对象，没有对象时提示「先新建一个对象」，新建函数也会被这个提示挡住。参考 `editors/ActionPanel.tsx:119-131`、`editors/FunctionPanel.tsx:223-253`；我们 `index.vue:130-141`
7. 点选行为：参考单击只选中，双击节点或边才打开面板，点空白只清选中、不关面板；我们单击就打开面板，点空白就关掉面板。参考 `nodes/ObjectTypeNode.tsx:39-42`、`Canvas.tsx:324-350`；我们 `graph-canvas/index.vue:194-209`、`definition-panel/index.vue:28`
8. 只读态面板：参考有专门的只读详情（分区展示数据来源、规则描述、缓存、函数体）；我们沿用编辑表单，整体置灰。参考 `Panel.tsx:22-37`、`ReadonlyDefinitionPanel.tsx:107-256`；我们 `definition-panel/*.vue`（`:disabled="!editable"`）
9. 校验：参考头部是实时徽标，显示「N 错误 M 警告」或通过盾牌，点开是下拉列表，只读态只显示计数；我们是「校验」按钮，点开弹窗才计算，没有常驻计数。参考 `Header.tsx:139-236`；我们 `graph-header/index.vue:84`、`lint-modal/index.vue`
10. 导入：参考是弹窗粘贴 JSON；我们是选文件、解析校验、再确认覆盖。参考 `Toolbar.tsx:342-366`；我们 `index.vue:176-203,320-337`
11. 自动布局：参考在弹层里选算法和方向，再点「应用布局」；我们是 5 个预设，点一下就执行。参考 `Toolbar.tsx:200-285`；我们 `graph-toolbar/index.vue:33-43,73-77`
12. 右键「在此创建对象实体」：参考打开创建表单，保存后落在点击位置；我们直接在点击位置生成对象。参考 `Canvas.tsx:417-426`；我们 `graph-canvas/index.vue:341-350`
13. 视口贴合：参考节点或边的集合一变就自动贴合；我们只在加载和自动布局后贴合。参考 `Canvas.tsx:191-197`；我们 `graph-canvas/index.vue:217-229`
14. 列表：参考头部统计按钮可以开关列表，并有激活态，列表项点「编辑 / 查看」开面板；我们点行就定位并开面板，统计按钮没有激活态。参考 `Header.tsx:64-95`、`panels/ObjectList.tsx:27-31`；我们 `graph-header/index.vue:66-77`、`index.vue:158-161`
15. 只读态撤销 / 重做：参考按钮在只读态禁用；我们只看历史栈，只读态拖动节点后撤销按钮能点，但快捷键被拦。参考 `Toolbar.tsx:159-182`；我们 `graph-toolbar/index.vue:57-66`、`index.vue:229-238`
16. 阶段条：参考草稿态也常驻显示；我们草稿态只在提示布局保存时出现。参考 `GraphWorkspace.tsx:267-319`；我们 `stage-bar/index.vue:34`
17. 删除确认框不支持回车确认。参考 `DeleteSelectedDialog.tsx:19-26`；我们 `delete-dialog/index.vue:26-56`
18. 搜索选中对象：参考只选中并居中，不开面板；我们选中就开面板。参考 `SearchPalette.tsx:68-76`；我们 `index.vue:153-156`
19. Ctrl+S：参考在草稿态总会触发保存；我们只在有改动时触发。参考 `GraphWorkspace.tsx:179-183`；我们 `index.vue:217-221`
20. [已知取舍4] 返回：参考有改动时弹原生确认，然后浏览器后退；我们回到详情页设计标签，用统一的离开确认弹窗。参考 `Toolbar.tsx:83-90`；我们 `index.vue:66-74`

**C 数据与状态**
1. 删除函数后：参考会把引用它的计算属性改回存储型，并禁用引用它的规则；我们只清掉动作上的校验函数，计算属性保留悬空的 `function_id`（立刻报校验错误），规则不动。参考 `store/ontologyStore.ts:787-838`；我们 `model.ts:469-495`
2. 保存被 422 拒绝时：参考提示前 3 条具体错误；我们只显示「结构校验未通过（N 个问题）」，丢掉了 `details.errors`。参考 `store/ontologyStore.ts:510-519`；我们 `store.ts:256-257`
3. 图标格式不兼容：参考存 emoji（12 个可选，带别名兜底）；我们存 `i-lucide-*` 名字且可自由输入，emoji 图标在我们的节点上渲染不出来。参考 `editors/ObjectTypePanel.tsx:22-23,187-202`、`utils/objectTypeIcon.ts:28-34`；我们 `definition-panel/object-form.vue:92-101`、`object-node/index.vue:25`
4. 导入导出格式互不兼容：参考是 {ontology, nodes, edges}，含实例和执行日志；我们是 ontology-structure v1，只有结构加布局。参考 `store/ontologyStore.ts:1111-1131`；我们 `model.ts:510-600`
5. 创建 / 删除关系规则的关系下拉：参考只列与动作对象相连的关系；我们列出全部关系。参考 `editors/RuleEditor.tsx:473-477,520-524`；我们 `definition-panel/action-form.vue:22,230-238`
6. 更新属性规则的目标属性：参考从动作对象的属性里选；我们是自由文本。参考 `editors/RuleEditor.tsx:423-435`；我们 `definition-panel/action-form.vue:239-247`
7. 必填拦截：参考在名称、显示名（关系还有源和目标，动作还有关联对象）为空时禁用「应用到画布」；我们允许留空，只靠校验列表报出来。参考 `editors/ObjectTypePanel.tsx:218`、`editors/LinkTypePanel.tsx:180`、`editors/ActionPanel.tsx:170`；我们 `lint.ts:46-48`
8. 函数绑定：参考对象函数和集合函数的「绑定对象实体」、校验函数的「绑定动作」都是必填；我们可选「不限定」。参考 `editors/FunctionPanel.tsx:224-253`；我们 `definition-panel/function-form.vue:116-135`
9. 新函数默认值：参考按类型和语言预填函数体模板，返回类型默认 string；我们函数体为空，一建就出「函数体为空」警告，返回类型默认 number。参考 `editors/FunctionPanel.tsx:40-101`；我们 `model.ts:212-228`
10. 标识符清洗不同：参考对象名和属性名只保留 a-z 与 _，关系、动作、函数、参数名只把空格转下划线并转小写；我们统一成 a-z0-9_ 并去掉结尾下划线，逐字输入「_」可能被吞（待实测）。参考 `utils/identifier.ts:8-14`、`editors/LinkTypePanel.tsx:98`、`editors/ActionPanel.tsx:92`；我们 `model.ts:95-101`
11. 校验规则差异：参考「未设主键」是警告，我们是错误；我们多了「名称为空」和「参数重名」；缺少基数非法值检查；主键只按属性名匹配（参考按 id 或名称）。参考 `utils/schemaLint.ts:79-85,115-117`；我们 `lint.ts:47,57-60,82-84`
12. 拖线确认框遇到重名：参考只提示，仍可创建；我们直接禁止。参考 `ConnectLinkDialog.tsx:51-52,96-98`；我们 `connect-dialog/index.vue:48-51`
13. 通知规则的默认接收人来源：参考是参数（parameter）；我们是常量（constant）。参考 `editors/RuleEditor.tsx:106`；我们 `model.ts:256`
14. 布局保存范围：参考只写已入库对象的坐标；我们把还没保存的新对象坐标也写进了布局。参考 `Canvas.tsx:213-226,240-258`；我们 `store.ts:277`
15. 「有未保存修改」的判断：参考只要有过编辑就算未保存，保存后才清除；我们和保存基线比较，撤销回原状就不算未保存。参考 `store/ontologyStore.ts:1237-1254`；我们 `store.ts:107`
16. 我们函数体的示例占位符 `objects.filter(o => …)` 不符合后端表达式语法，AgentOS 的表达式引擎不支持箭头函数。参考无；我们 `definition-panel/function-form.vue:43-47`、`AgentOS/ontology/expression.py:1-6`

**D 文案与视觉**
1. 术语：参考统一用「对象实体 / 实体关系 / 执行动作 / 激活函数」（头部统计、工具栏、右键菜单、空态按钮、面板标题都是）；我们全用「对象 / 关系 / 动作 / 函数」。用户就是按这四个词找入口的。参考 `Header.tsx:65-94`、`Toolbar.tsx:95-117`、`Canvas.tsx:391,409,419,532`；我们 `graph-header/index.vue:39-44`、`graph-toolbar/index.vue:21-25`、`graph-canvas/index.vue:321-353,405-406`、`model.ts:415-421`
2. 字段标签：参考是「实体标识 / 实体名称 / 实体描述」「关联对象实体」「执行规则」「参数列表」「属性定义」；我们是「名称 / 显示名 / 描述」「绑定对象」「规则」「参数」「属性」。参考 `editors/ObjectTypePanel.tsx:137-159`、`editors/ActionPanel.tsx:120`；我们 `definition-panel/object-form.vue:62-90`、`definition-panel/action-form.vue:89,120,184`
3. 规则类型名：参考是「创建实体关系 / 删除链接 / 验证规则」；我们是「创建关系 / 删除关系 / 校验」。参考 `editors/RuleEditor.tsx:39-47`；我们 `model.ts:262-271`
4. 基数显示：参考是「一对一 … 多对多」；我们是「one-to-many · 1:N」。参考 `editors/LinkTypePanel.tsx:160-163`；我们 `definition-panel/link-form.vue:19-22`
5. 面板标题：参考是「创建 / 编辑 + 类型名」；我们是「类型标签 + 元素名」。参考 `editors/DefinitionPanelShell.tsx:3-15`；我们 `definition-panel/index.vue:29-35`
6. 保存按钮文案：参考有「保存全部更改 / 保存中… / 重试 / 已保存到数据库（常驻）」几种状态；我们是一个「保存」按钮，旁边注「有未保存修改」或「已保存」（3 秒后消失）。参考 `Header.tsx:238-323`；我们 `graph-header/index.vue:46-52,82-92`
7. 头部缺「更新于」时间，版本号也没补 v 前缀。参考 `Header.tsx:59,130-131,325-328`；我们 `graph-header/index.vue:60-64`
8. 定义面板：参考浮在画布右侧上层；我们和画布并排，会挤压画布。参考 `Panel.tsx:40`；我们 `definition-panel/panel.module.css:2-10`
9. 工具栏位置：参考在左侧垂直居中；我们在左上。参考 `Toolbar.tsx:125`；我们 `graph-toolbar/index.module.css:1-5`
10. [已知取舍2] 函数类型和语言：参考是带说明的卡片按钮；我们是下拉。参考 `editors/FunctionPanel.tsx:195-221,274-300`；我们 `definition-panel/function-form.vue:96-145`
11. [已知取舍2] 去掉的说明文字：人工审批说明、函数体可用变量说明、删除关系条件说明、调用接口和通知渠道提示、空态引导句、只读面板底注、阶段条长说明。参考 `editors/ActionPanel.tsx:141-147`、`editors/FunctionPanel.tsx:315-328`、`editors/RuleEditor.tsx:536-538,622,665,697-699`、`Canvas.tsx:521-525,534`、`ReadonlyDefinitionPanel.tsx:251-253`、`GraphWorkspace.tsx:267-275`；我们无
12. [已知取舍1] 深色玻璃质感、连线流动动画、节点发光、渐变按钮。参考 `palantir-graph.css`、`Canvas.tsx:39-47`、`nodes/ObjectTypeNode.tsx:59-64`；我们改用 CSS Modules
13. 节点上的属性类型：参考显示原始类型名（string / number）的彩色徽标；我们显示「文本 / 数字」。参考 `nodes/ObjectTypeNode.tsx:102-104`；我们 `types.ts:41-50`
14. 我们自己加了一句说明，和「少副文字」相违：校验弹窗空态的「主键、关系两端、计算属性与动作绑定都正常」。参考无；我们 `lint-modal/index.vue:24`

**E 我们多出来的**
1. 动作编辑面板里的「校验函数」下拉（参考只在只读详情里展示）。参考 `ReadonlyDefinitionPanel.tsx:169`；我们 `definition-panel/action-form.vue:107-116`
2. 关系的「源角色 / 目标角色」可编辑（连线框和关系面板都有）；参考只展示。参考 `panels/LinkList.tsx:147-158`；我们 `connect-dialog/index.vue:105-114`、`definition-panel/link-form.vue:83-102`
3. 「调用函数」规则类型。参考无；我们 `model.ts:257-258,270`
4. 函数「启用」开关；返回类型多了「集合」和「校验结果」。参考固定 enabled: true，见 `editors/FunctionPanel.tsx:113`；我们 `definition-panel/function-form.vue:28-39,146-154`
5. 对象属性可选「引用」类型并选目标对象（参考只有动作参数有引用类型）。参考 `editors/PropertyEditor.tsx:18-26`；我们 `definition-panel/property-table.vue:27,134-142`
6. 动作参数多一个「显示名」字段。参考无；我们 `definition-panel/action-form.vue:143-150`
7. 对象面板的「关联」区：关系、动作、函数可以点击跳转，另有只读哨兵列表。参考无；我们 `definition-panel/object-form.vue:147-192`
8. 右键菜单：只读态也会弹出（项置灰）；多了「新建关系」「居中显示」「显示全部」。参考只读态不弹，见 `Canvas.tsx:352-370`；我们 `graph-canvas/index.vue:291-354`
9. 画布缩放控件。参考无；我们 `graph-canvas/index.vue:397`
10. Delete 键也能删动作和函数（参考只删对象和关系）。参考 `GraphWorkspace.tsx:196-205`；我们 `index.vue:239-244`
11. 级联删除范围更广：哨兵、对象映射、关系映射、哨兵对动作的引用一并清理并列在确认框里。参考无；我们 `model.ts:357-467`
12. 导入前先解析校验、确认覆盖，并自动清理失效的映射和哨兵。参考无；我们 `model.ts:552-600`、`store.ts:421-438`
13. 站内路由跳转也拦截未保存的修改。参考无；我们 `index.vue:67-70`
14. 连续输入在 1.2 秒内合并成一步撤销。参考无；我们 `history.ts:3-39`
15. 新建对象自动放在已有布局右侧并居中；新建关系名自动去重。参考无；我们 `store.ts:311-324`、`model.ts:187-195`
16. 加载失败卡片（重试 / 打开历史版本 / 返回本体）。参考无；我们 `index.vue:269-279`
17. 边标签多显示基数（关系名加「1:N」）。参考 `edges/MultiConnectionEdge.tsx:23`；我们 `graph-canvas/index.vue:123`

总计 91 条（A 24、B 20、C 16、D 14、E 17）。其中已知取舍 5 条：取舍 1 两条、取舍 2 两条、取舍 4 一条。待确认 3 条：A1、A23、C10。

## 附录 5　图谱编辑器·运行态与哨兵（73 条）

**哨兵在我们这边的位置**
- 定义编辑：任何地方都没有。图谱的 `graph/model.ts:36` 留了 `sentinel` 这个元素类型，但没有入口能选中它；`store.ts:233` 只是在保存时把哨兵原样带上。
- 动作绑定：只有只读展示（动作名加参数名），在 `detail/tabs/design/components/sentinel-panel/index.vue:146-165`。
- 触发历史：没有列表界面。`detail/tabs/governance/use-governance-data.ts:26` 拉了触发记录，只用来算 KPI 命中数和拼待审批说明。
- 运行状态：只读状态点（在线/影子/停用/待试跑/不兼容），在 `design/sentinel-detail.ts:16-24` 和 `graph/components/definition-panel/object-form.vue:182-191`。没有 CDC 执行链状态。
- 静默/启用：前端没有，后端也没有接口（`AgentOS ontology_runtime/api.py:336-371` 只有两个 GET）。

路径约定：「参考」省略前缀 `OpenOntology/frontend/src/palantir-graph/`，`panels/` 指 `components/panels/`。「我们」省略前缀 `console/src/routes/ontology/graph/components/`，另写了前缀的除外。

**A 功能缺失或入口断**
1. 图谱里完全打不开哨兵面板。参考的浮动菜单有「哨兵引擎」，所有阶段都能打开，草稿态可编辑；这和取舍 9 要求的完整编辑直接冲突。参考 `FloatingMenu.tsx:100-111`、`workspaceCapabilities.ts:66-68`、`GraphWorkspace.tsx:393`；我们 `runtime-menu/index.vue:44-54`
2. 草稿态不能新建、编辑、删除哨兵。参考删除前会确认「删除该哨兵？触发历史会保留」，保存写回版本工作区。我们后端的整体保存接口已经接受 `sentinels` 字段，可以直接用。参考 `panels/SentinelDefinitionList.tsx:45-49,64-73`、`panels/useSentinelPanelController.ts:161-197,308-330`；我们 无
3. 缺哨兵表单的「名称」和「监听对象」：自动分配代号 a/b/c、选对象类型、增删阶段对象、选「动作目标对象」；改了对象类型会清掉旧的关系约束。参考 `panels/SentinelDefinitionEditor.tsx:186-237,283-366`；我们 无
4. 缺「对象关联」：多个对象两两列出可用的有向关系供选择，不选就按全组合匹配，并给出歧义提示和当前约束。参考 `panels/SentinelDefinitionEditor.tsx:141-184,369-420`；我们 无
5. 缺句式条件编辑器：逐行写「当 X 的 属性 运算符 值 / 另一对象属性」，运算符按属性类型给，可切换「全部 / 任一」，有高级模式（写原始表达式），并实时显示「生成的规则」。参考 `panels/SentinelDefinitionEditor.tsx:557-701`、`panels/sentinelDefinitionCompiler.ts:23-29,136-165`；我们 无
6. 缺事件模式（CEP）编辑：每个阶段的事件条件和限时、缺省限时、缺失分支、窗口聚合（统计函数、比较方式、阈值、属性、窗口）、模式完成条件。参考 `panels/SentinelDefinitionEditor.tsx:423-555`；我们 只有只读摘要 `detail/tabs/design/sentinel-detail.ts:52-65`
7. 缺「命中后执行的动作」绑定。可多选动作；每个参数的来源可选默认值、命中对象属性、固定值、主对象实例 ID、事件上下文、字符串模板，旧配置原样保留；有枚举下拉、布尔下拉、数值非法提示、必填未绑定提示。参考 `panels/SentinelActionBindingsEditor.tsx:51-331`；我们 只读，`detail/tabs/design/components/sentinel-panel/index.vue:146-165`
8. 缺触发设置：「数据变化时」、「定期扫描」加间隔秒数、4 种触发方式下拉（事件模式会强制同时开启变化和扫描）、「静默」复选框；还有「创建 / 保存 / 取消」，名称为空时不能保存。参考 `panels/SentinelDefinitionEditor.tsx:714-761`；我们 无
9. 缺草稿态的哨兵启用/停用切换。参考 `panels/SentinelDefinitionList.tsx:68-69`、`panels/useSentinelPanelController.ts:241-263`；我们 无
10. 缺当前发布的运行开关「启用/停用」「静默/解除静默」。参考带发布 ID 和代次做乐观并发，遇到冲突错误码会自动刷新。后端没有对应接口。参考 `panels/SentinelDefinitionList.tsx:74-95`、`panels/useSentinelPanelController.ts:265-306`；我们 无
11. 缺「手动触发」：只在当前发布可用，触发后切到触发日志，并给本次产生的记录打上「本次手动触发」标记。后端没有接口。参考 `panels/SentinelPanel.tsx:71-75`、`panels/useSentinelPanelController.ts:199-239`、`panels/SentinelFiringHistory.tsx:36-43`；我们 无
12. 缺哨兵面板的「哨兵 (N) / 触发日志 (N)」两个 Tab，以及列表卡片摘要（状态点、静默徽标、监听对象、条件、动作数和触发时机）。参考 `panels/SentinelPanel.tsx:83-92`、`panels/SentinelDefinitionList.tsx:51-104`；我们 无
13. 缺触发日志。参考展示：状态中文名、来源、命中数、动作数、耗时、时间，新进入/已离开的计数和前 3 个键，没有变化时的说明，以及每个动作的结果（效果、错误、校验错误）。参考 `panels/SentinelFiringHistory.tsx:24-76`、`panels/SentinelFiringSummary.tsx:3-63`；我们 无
14. 缺运行状态区：按阶段显示状态横幅，以及变化执行链（CDC）健康：Worker 是否在跑、held/pending/processing/retry/dead 各多少、最近错误。后端没有 cdc-status 接口。参考 `panels/SentinelRuntimeStatus.tsx:20-68`；我们 无
15. 缺试跑态的哨兵视图：冻结的定义，加上本次隔离试跑的评估结果。我们的工作区里已有 `trial_run` 字段，但没用上。参考 `panels/useSentinelPanelController.ts:81-105`；我们 无
16. 缺 Header 上保存后的「⚡ 触发 N 个哨兵」徽标。待确认：草稿保存是否会返回哨兵评估汇总。参考 `components/Header.tsx:116-121`；我们 `graph-header/index.vue:81-93`
17. 「图数据库视图」整块没有。参考所有阶段都能打开，纯前端计算，不需要后端，共 6 个 Tab：
    - 概览：4 个统计数、映射规则、Schema 预览（点击跳到 Schema）
    - 可视化：力导向图，可拖拽、缩放、重排、重置，选中节点显示其关系
    - Schema：搜索，按全部/节点/关系筛选，属性表带主键和必填约束，关系带基数
    - Cypher：生成约束、索引、建节点、建关系、常用和高级查询语句，可一键复制
    - 分析：平均属性数、密度、平均度、连接最多的 Top5、基数分布
    - 导出：下载或复制 `schema.cypher`

    参考 `FloatingMenu.tsx:65-75`、`panels/GraphDatabaseView.tsx:401-970`、`panels/ForceGraph.tsx:520-600`；我们 无
18. [已知取舍1·待确认] 浮动菜单的「本体助手」（HelpGuide 帮助文档，分概述、对象、关系、动作、画布、导入导出、图数据库、方法论等节）没有。参考 `FloatingMenu.tsx:112-122`、`panels/HelpGuide.tsx:48-600`；我们 无
19. 动作列表缺行内「执行动作」按钮，函数列表缺行内「测试函数」按钮。我们 runtime-menu 对外暴露的打开执行器、打开测试器两个方法没有任何地方调用。参考 `panels/ActionList.tsx:109-117`、`panels/FunctionList.tsx:73-78,134-140`；我们 `list-drawer/index.vue:62-82`、`runtime-menu/index.vue:62`
20. 函数编辑面板缺「测试」按钮。待确认：参考这个按钮写的 store 标志在 GraphWorkspace 里没人读，实际可能不生效。参考 `components/editors/FunctionPanel.tsx:132-150,371-375`；我们 `definition-panel/function-form.vue` 无
21. 执行动作缺「模拟执行」（dry-run，不写入）。后端和我们的接口函数都已支持 `dry_run`，只是界面没有传。参考 `panels/ActionRunner.tsx:334-342`；我们 `runtime/action-runner.vue:85-89,157-159`、`console/src/http/ontology/editor.ts:17`
22. 执行动作缺动作描述，也缺「执行规则（N 条启用）」清单（按类型显示图标，停用的划线）。参考 `panels/ActionRunner.tsx:228-232,305-323`；我们 无
23. 执行结果缺分块展示：逐条校验结果、N 项执行效果（带类型图标和目标类型）、错误列表、耗时。参考 `panels/ActionRunner.tsx:356-446`；我们 `runtime/action-runner.vue:161-162`
24. 函数测试缺：类型、语言、目标对象徽标和函数描述；所选实例的属性预览（前 8 项）；对象集函数的「对象集大小 N 个对象」；结果分块（成功/失败、耗时、返回值、执行日志）。参考 `panels/FunctionTester.tsx:222-236,260-284,334-383`；我们 `runtime/function-tester.vue:101,114`
25. 实例浏览缺：「显示派生属性」开关、主键和派生列的标识、列头的「显示名(name)」、类型下拉里带实例数。参考 `panels/InstanceBrowser.tsx:156-173,228-237`；我们 `runtime/instance-browser.vue:28-30,75`
26. 实例浏览缺「集合指标」条（对象集函数的聚合结果，可刷新；TypeScript 函数由前端计算兜底）。后端没有聚合接口。参考 `panels/InstanceBrowser.tsx:45-84,177-209`；我们 无
27. 实例浏览缺每行的「属性溯源」按钮和事实抽屉。图谱里看不到任何事实。数据页有一个简版事实历史，但从图谱进不去。参考 `panels/InstanceBrowser.tsx:238-240,263-279,289-295`；我们 无（`detail/tabs/data/components/instance-drawer/index.vue:117-160`）
28. 事实抽屉缺：按属性筛选、时间线（区分替代旧值和首个事实）、种类徽标（派生/链接/存在性/决策/缺席）、操作者、来源数据版本、置信度，以及「推导自 / 因果 / 覆盖」指针，点击可跳转并高亮。参考 `panels/InstanceFactsDrawer.tsx:138-261`；我们 无（数据页只有种类、时间、属性→值、来源）
29. 事实抽屉缺「时态回放」：选一个时刻（或点「现在」）后点「回放」，看那一刻的属性和派生值、实例是否已删除、以及该时刻前的事实数，可清除。后端没有 as-of 接口。参考 `panels/InstanceFactsDrawer.tsx:96-113,264-327`；我们 无
30. 运行历史缺「待审批」Tab：「批准并执行」、「拒绝」（填写原因）、对已批准未执行完的「恢复执行」，有处理中反馈条，有待审批时自动切到这个 Tab。图谱里现在没有地方能审批。参考 `panels/RunHistoryPanel.tsx:81-85,95-156,232-242,273-327`；我们 `runtime/run-history.vue` 无（审批只在 `detail/tabs/governance/index.vue:326-340`）
31. 运行历史缺「哨兵触发」和「通知」两个 Tab。通知后端没有接口。参考 `panels/RunHistoryPanel.tsx:181-186,367-423`；我们 无
32. Action 日志每行缺：前 4 条效果和总数、批准/拒绝人和原因、dry-run 标记、第一条错误。参考 `panels/RunHistoryPanel.tsx:330-361`；我们 `runtime/run-history.vue:78-90`
33. 缺试跑态的「隔离试跑」摘要卡：状态、计数网格、外部动作执行数（副作用已阻断）。参考 `panels/RunHistoryPanel.tsx:244-262`；我们 无
34. 自治卡片缺：
    - 近期批准率进度条（按是否达标变色），以及「近期次数 / 门槛次数」
    - 累计赞成/反对数
    - 自动执行次数和失败数
    - 绑定的哨兵及其影子标记
    - 建议理由框，卡片边框按建议着色
    - 等级徽标的释义提示

    参考 `panels/AutonomyPanel.tsx:141-222`；我们 `runtime/autonomy-panel.vue:64-93`
35. 自治面板缺刷新按钮。参考 `panels/AutonomyPanel.tsx:103-106`；我们 `runtime/autonomy-panel.vue:58-96`

**B 交互或行为不同**
1. 非当前发布态下，我们的菜单项是禁用的，打开函数也会直接返回。参考菜单项始终能点，只在标签下标「仅查看 · 原因」，面板以只读打开，仍能看动作的参数和规则、函数定义、审批配置、哨兵定义。参考 `FloatingMenu.tsx:163-192`、`panels/ActionRunner.tsx:194-198`、`panels/FunctionTester.tsx:190-194`、`panels/AutonomyPanel.tsx:114-130`；我们 `runtime-menu/index.vue:25-54`
2. [已知取舍1] 浮动菜单：参考是圆形按钮展开成竖排的 8 张卡片；我们是下拉菜单，两组共 5 项，按钮提示只有「运行时」。参考 `FloatingMenu.tsx:149-226`；我们 `runtime-menu/index.vue:65-73`
3. 画布右键「浏览实例」：参考只在草稿态有右键菜单，这一项可点；我们所有阶段都有这一项，但只在当前发布可用。待确认：参考这里本身和它的能力表矛盾。参考 `components/Canvas.tsx:383-397`；我们 `graph-canvas/index.vue:322-328`
4. 执行动作的动作选择：参考带着指定动作打开时隐藏动作下拉，不带时默认空并显示「请从上方选择一个动作」；我们下拉始终可改，默认选中第一个动作。参考 `panels/ActionRunner.tsx:200-223,450-455`；我们 `runtime/action-runner.vue:21,114-117`
5. 执行动作的目标实例：参考是可选的，默认不选；我们自动选中第一条，而且下拉没法清空，所以请求里总会带上目标实例 ID。参考 `panels/ActionRunner.tsx:235-256`；我们 `runtime/action-runner.vue:45,120-127`
6. 执行动作参数：参考布尔是「-- / true / false」三态下拉，标签显示「参数名(类型)」；我们布尔用开关、默认 false，标签显示显示名。参考 `panels/ActionRunner.tsx:265-300`；我们 `runtime/action-runner.vue:129-151`
7. 需审批的动作：参考在执行后提示用户去运行历史的待审批区处理；我们在执行前提示，执行后只有一行状态，而且图谱里没有地方审批。参考 `panels/ActionRunner.tsx:388-392`；我们 `runtime/action-runner.vue:100,154`
8. 函数测试的参数：参考按参数定义逐个输入（数字框、勾选框、文本框，占位符用参数描述）；我们改成了整段 JSON 文本框。参考 `panels/FunctionTester.tsx:126-164,287-301`；我们 `runtime/function-tester.vue:20,57-67,106-109`
9. 函数测试的执行引擎：参考可勾选「后端权威引擎」，TypeScript 函数或有未保存改动时改用前端沙箱；我们一律调后端，后端对 TypeScript 函数直接返回「暂不执行」。参考 `panels/FunctionTester.tsx:37-50,103-123,304-317`；我们 `runtime/function-tester.vue:72-75`、`AgentOS ontology_runtime/governance.py:693-696`
10. 实例浏览：参考默认不选类型，一次展示该类型的全部实例和全部属性列；我们默认选第一个类型，只显示前 3 个属性，每页 20 条。参考 `panels/InstanceBrowser.tsx:34,224-285`；我们 `runtime/instance-browser.vue:19,30,99-104`
11. 自治等级切换：参考先弹确认框再切；我们点了立即切。参考 `panels/AutonomyPanel.tsx:61-64`；我们 `runtime/autonomy-panel.vue:41-54`

**C 数据与状态**
1. 可用阶段不同。参考：实例和运行历史在「当前发布 + 试跑」可用，自治、执行动作、测试函数只在当前发布，哨兵和图数据库所有阶段都可用。我们 5 项一律只在当前发布可用。参考 `workspaceCapabilities.ts:43-78`；我们 `runtime-menu/index.vue:22-23,46-52`
2. 试跑态的实例：参考读版本工作区里的隔离实例；我们调的是当前发布的实例接口，试跑数据看不到。参考 `panels/InstanceBrowser.tsx:31,88,147-148`；我们 `runtime/instance-browser.vue:39-44`
3. Bug：从实例浏览进入执行动作时传进来的实例，会被立即执行的监听清空，换成第一条实例。参考 无此入口；我们 `runtime/action-runner.vue:26,53-63`
4. 执行动作和函数测试的候选实例只拉前 50 条，排在后面的实例选不到。参考取全量。参考 `panels/ActionRunner.tsx:70-73`、`panels/FunctionTester.tsx:52-55`；我们 `runtime/action-runner.vue:43`、`runtime/function-tester.vue:42`
5. 函数测试：参考对象函数和校验函数（`action_validation`）都要求选实例，没有实例时禁用执行按钮并提示；我们只对对象函数要求，按钮也不禁用。参考 `panels/FunctionTester.tsx:58-61,240-247,322`；我们 `runtime/function-tester.vue:28,112`
6. 自治晋升：参考只有后端建议「晋升」时才能升到 L2，按钮提示里写明门槛；我们 L1 一律可以晋升。参考 `panels/AutonomyPanel.tsx:156-170`；我们 `runtime/autonomy-panel.vue:74-82`
7. 自治批准率：参考用近期批准率去比门槛；我们显示的是累计批准率。参考 `panels/AutonomyPanel.tsx:138,184-193`；我们 `runtime/autonomy-panel.vue:68-69`
8. 自治切换后，参考会把本地动作的审批开关同步改掉；我们不同步，图谱里动作的审批开关仍显示旧值。参考 `panels/AutonomyPanel.tsx:69-76`；我们 `runtime/autonomy-panel.vue:46-48`
9. 实例值是对象时，参考用 JSON 显示；我们直接转字符串，会显示成 `[object Object]`。参考 `panels/InstanceBrowser.tsx:90-94`；我们 `runtime/instance-browser.vue:63-66`
10. 真实执行动作后，参考会重新加载后端数据；我们不刷新。参考 `panels/ActionRunner.tsx:114-121`；我们 `runtime/action-runner.vue:84-89`
11. 运行历史里 `executing` 状态：参考显示「已批准，待恢复执行」并可恢复；我们显示「执行中」。参考 `panels/RunHistoryPanel.tsx:169-179`；我们 `runtime/run-history.vue:35`
12. 我们的哨兵触发记录类型里，动作结果只有动作 ID、日志 ID、状态，没有效果和错误，补触发日志需要后端补字段或关联动作日志。参考 `panels/SentinelFiringHistory.tsx:62-72`；我们 `console/src/interfaces/ontology/model.ts:1350`

**D 文案与视觉**
1. [已知取舍1] 各面板去掉了渐变头部、图标色块、毛玻璃遮罩和 emoji（👍👎⚡🔄），统一用 USlideover。参考 `panels/ActionRunner.tsx:169-191` 等；我们 `runtime/*.vue`
2. [已知取舍2] 面板副标题都去掉了（如「监听对象变化 → 条件判断 → 执行动作」「Function Tester - …」等）。参考 `panels/SentinelPanel.tsx:67`、`panels/FunctionTester.tsx:180`、`panels/RunHistoryPanel.tsx:200`、`panels/AutonomyPanel.tsx:99`、`panels/InstanceBrowser.tsx:120-124`；我们 无
3. [已知取舍2·待确认] 各面板按阶段显示的只读说明横幅都没有，我们只在菜单按钮的提示里写了一句。这些横幅更像状态说明而不是副文字，按取舍 2 去掉是否合适需要确认。参考 `panels/ActionRunner.tsx:194-198`、`panels/InstanceBrowser.tsx:137-152`、`panels/RunHistoryPanel.tsx:244-250`、`panels/AutonomyPanel.tsx:114-118`；我们 `runtime-menu/index.vue:23,67`
4. 自治面板我们反而留了一句说明「人审阶段积累的批准率达到要求后可晋升自动执行；切换立即生效。」，和取舍 2 不一致。参考 `panels/AutonomyPanel.tsx:235-238`；我们 `runtime/autonomy-panel.vue:60`
5. 名称改了：
    - 菜单：实例数据→实例浏览，测试函数→函数测试
    - 面板标题：动作执行器→执行动作，函数测试器→函数测试，对象实例浏览器→实例浏览
    - 按钮：执行动作→执行，执行函数→运行；参考在不可执行时按钮文字会变成「当前状态不可执行」

    参考 `FloatingMenu.tsx:55,138`、`panels/ActionRunner.tsx:179,351`、`panels/FunctionTester.tsx:179,330`、`panels/InstanceBrowser.tsx:119`；我们 `runtime-menu/index.vue:46,52`、`runtime/action-runner.vue:109,158`、`runtime/function-tester.vue:93,112`、`runtime/instance-browser.vue:72`
6. 执行结果文案：参考是「模拟执行成功 / 执行成功 / 已提交，等待人工审批 / 校验未通过 / 执行失败」；我们是「校验通过（未写入）/ 执行成功 / 已进入待审批，等待人工裁决」，失败时直接显示错误。参考 `panels/ActionRunner.tsx:138-146`；我们 `runtime/action-runner.vue:97-105`
7. 函数测试在函数下面显示的是函数源码，参考显示的是函数描述。参考 `panels/FunctionTester.tsx:236`；我们 `runtime/function-tester.vue:101`
8. 面板宽度：我们统一用 `sm:max-w-xl`；参考实例浏览是 6xl、图数据库 4xl、哨兵 640px、其他 2xl、事实抽屉 md。参考 `panels/InstanceBrowser.tsx:110`、`panels/SentinelPanel.tsx:58`；我们 `runtime/*.vue`

**E 我们多出来的**
1. 实例浏览每行有「执行动作」按钮，会自动挑该类型的第一个动作。参考的实例浏览虽有这个回调参数但没用。参考 `panels/InstanceBrowser.tsx:25`；我们 `runtime/instance-browser.vue:31,89-96`、`runtime-menu/index.vue:56-60`
2. 实例浏览有关键词搜索和分页。我们 `runtime/instance-browser.vue:20-22,58-61,99-104`
3. 运行历史有状态筛选下拉，以及触发来源列、目标实例列和相对时间。我们 `runtime/run-history.vue:20-26,85-89`
4. 执行动作的参数支持枚举下拉。我们 `runtime/action-runner.vue:131-137`
5. 需审批的动作在执行前就有提示。我们 `runtime/action-runner.vue:154`
6. 自治 L0 行显示「由哨兵静默决定」。我们 `runtime/autonomy-panel.vue:92`
7. 对象定义面板列出绑定该对象的哨兵（带状态点和提示，不可点）。我们 `definition-panel/object-form.vue:182-191`

总计 73 条：A 35、B 11、C 12、D 8、E 7。其中已知取舍或待确认取舍共 5 条（A18、B2、D1、D2、D3）。另外 A10、A11、A14、A26、A29、A31 需要后端先补接口。

## 附录 6　映射工作台（45 条）

路径前缀：参考在 `OpenOntology/frontend/src/pages/ontologies/` 下，简写 `MCP` = `mapping/MappingConfigurationPage.tsx`；我们在 `console/src/routes/ontology/mapping/` 下，另有注明的除外。

**A 功能缺失或入口断**
1. 缺头部「模型结构」按钮。参考可直接跳回图谱编辑器并带上 versionId，有未保存改动时先弹确认；我们没有任何跳到图谱的入口。参考 `MCP:966-974,995`、`graph/OntologyGraphPage.tsx:18-27`。我们 无（`index.vue:446-480`）
2. 缺历史映射的主键补齐。参考加载时如果发现对象映射没有 `__primary_key__`，会把页面标为未保存，并提示「检测到 N 个历史对象映射可补齐稳定身份列，请保存一次完成兼容升级」；我们直接把加载结果当基线，用户没有入口触发这次保存。参考 `MCP:376-384,474-480`。我们 无（`index.vue:148-156`）
3. 缺画布顶部「连线追踪」面板。参考在选中或悬停连线时显示「数据集名·列 → 本体元素名·属性」和异常原因；聚焦节点时显示「已聚焦「X」，N 条相关连线」；还有对象/关系/异常三色图例和「清除聚焦」按钮。我们只有连线上的「列 → 属性」悬停标签和异常原因。参考 `MCP:1085-1101`。我们 `components/canvas-edge/index.vue:48-53`，`components/mapping-canvas/index.vue:258-263` 无面板
4. 缺未保存状态提示。参考底部统计条显示「有未保存更改 / 已与数据库同步」，没有改动时保存按钮显示「已保存」；我们统计条只有节点数和连线数，按钮始终显示「保存配置」。参考 `MCP:995,1104`。我们 `components/mapping-canvas/index.vue:261-263`、`index.vue:470`
5. [已知取舍3] 没有智能建议按钮、Agent 待确认建议数徽标、建议面板（应用/确认/驳回）和驳回确认弹窗。参考 `MCP:230-244,832-935,995,1130-1154`。我们 无
6. [已知取舍1] 没有新手教程（首次进入自动弹出、头部书本按钮、4 步卡片）。参考 `MCP:224,975-981,995,1156`。我们 无

**B 交互或行为不同**
1. 未保存的判定口径不同。参考加节点、删节点、清空画布都算改动，保存按钮会亮，离开要确认；我们只比较连线和自动灌入开关，只加节点不算改动。参考 `MCP:295,320,822,1072-1073`。我们 `index.vue:94-96`、`mapping-model.ts:306-309`
2. 保存成功后的画布不同。参考保持画布原样，没连线的节点还在；我们用返回结果重建画布，没连线的节点会消失。参考 `MCP:759-765`。我们 `index.vue:384-387`
3. 操作反馈的方式不同。参考统一用头部下方一条可关闭的常驻提示条，覆盖连线被拒、保存成功或失败、位置保存失败、存在问题「尚未写入数据库」等情况；我们改用会自动消失的 toast，有问题时只显示问题列表。参考 `MCP:223,499-510,701,765-767,781,998`。我们 `components/mapping-canvas/index.vue:133,150`、`index.vue:316,388,394-399`
4. focus 参数处理不同。参考只在目标已经在画布上时高亮，否则不做任何事；我们会把未配置的目标连同它已映射的数据集临时放上画布，并缩放过去。参考 `MCP:472-473`。我们 `index.vue:251-277`
5. [已知取舍4] 返回行为不同。参考优先浏览器后退，没有历史时回图谱或详情的 versions / data-mapping 标签；我们固定回详情 `tab=data-mapping`。参考 `MCP:948-965`。我们 `index.vue:98,410-412`
6. [已知取舍4] 地址不同。参考是 `/ontologies/:id/graph?view=mapping`（另有 `/mapping-config` 路由）；我们是独立路由 ontology-mapping。参考 `graph/OntologyGraphPage.tsx:15-31`、`App.tsx:208`。我们 `src/routes/index.ts:66-70`
7. 非法连线的拦截时机不同。参考允许拖出，在 onConnect 里拒绝并提示；我们拖动过程中就用 isValidConnection 拦住，松手后再 toast 原因。参考 `MCP:493-513`。我们 `components/mapping-canvas/index.vue:124-151`
8. 初始视口不同。参考用 fitView（padding .18）把全图居中；我们对齐内容左上角，缩放下限 0.65。参考 `MCP:1081`。我们 `components/mapping-canvas/index.vue:187-209`
9. 资产搜索范围不同。参考只按数据集名过滤（占位符虽写了「或字段」）；我们同时匹配列名和显示名。参考 `MCP:986,1004`。我们 `components/asset-panel/index.vue:27-33`
10. 保存校验的类型不兼容提示不同。参考合并成一条「存在 N 条…连线类型不一致」；我们每条连线单独列出。参考 `MCP:668`。我们 `mapping-model.ts:552-555`

**C 数据与状态**
1. 画不出来的映射处理相反。数据集不在资产列表、或目标对象解析不到时，参考保存时不会带上这条对象映射，等于删除；关系映射的端点缺失则成为异常连线，阻止保存。我们把这类映射原样保留。参考 `MCP:364-369,409-410,705-758`。我们 `mapping-model.ts:383-388,590,712-720`
2. 瘦关系（没有边数据集）的属性映射不同。参考只给胖关系画属性线，瘦关系的属性映射加载后不显示，再保存就丢了；我们会画出来并保存。参考 `MCP:411-414`。我们 `mapping-model.ts:464-469`
3. 我们多了两条关系校验，参考没有：瘦关系两根外键所在的数据集必须先分别映射到两端对象；关系属性只能从外键所在的数据集连线。参考 `MCP:641-656`。我们 `mapping-model.ts:632-658`
4. 保存载荷不同。参考每次都写 entity_class=对象名、status='draft'、confidence=1，并丢掉其它隐藏键；我们沿用已有映射的 entity_class / status / confidence，并带回不归画布管的隐藏键。参考 `MCP:705-757`。我们 `mapping-model.ts:527-533,684-710`
5. 布局保存范围不同。参考只写已被保存映射引用的节点，键是 `dataset:` / `object:` / `relation:`；我们写画布上所有节点（包括未保存的草稿节点），键加 `l2:mapping:` 前缀，并同步改本地 canvas_layout。参考 `MCP:261-277,773-783`。我们 `index.vue:308-318`、`mapping-model.ts:72,362-364`
6. 右栏「N 个尚未配置」口径不同。参考只统计当前标签（对象或关系）；我们把对象和关系合计，为 0 时显示「全部已配置」。参考 `MCP:1126`。我们 `index.vue:107-116`、`components/ontology-panel/index.vue:97-100`
7. 映射目标的解析方式不同。参考用 target_object_type_id，没有时用后端给的 resolved_object_type.id；我们在 target 不在当前对象列表时视为未绑定，没有 target 时按 entity_class 名称匹配，关系按名称兜底时还要求 link_type_id 为空。参考 `detail/mapping/mapping-data.ts:187-194`。我们 `mapping-model.ts:122-130`
8. 待确认：预览返回空列时，参考显示「当前数据集暂无可预览数据」；我们只判断 preview 是否存在，空列可能渲染成空表。参考 `MCP:1107`。我们 `components/preview-panel/index.vue:54-61`
9. field_mapping 的方向不同。参考对象映射是「列→属性」，关系映射是「属性→列」；我们两者都是「属性→列」。这是 AgentOS 的契约（`ontology/gates.py:190-196`、`ontology/projection.py:44-49`），列出来备查，不是问题。参考 `MCP:386,626,655`。我们 `object-mapping-primary-key.ts:2`、`mapping-model.ts:443-450,565`

**D 文案与视觉**
1. 资产行和画布节点缺数据性的副信息（这些是数据，不是释义句）：
   - 资产行「成品/人工数据集 · N 行 · N 字段」
   - 数据集节点「来源 · N 行」
   - 对象节点「对象实体 · N 个属性」
   - 关系节点「实体关系 · 基数」

   我们只在关系节点留了「源对象名 → 目标对象名」，基数完全没有。参考 `MCP:97,119,140,1030`。我们 `components/canvas-node/index.vue:43`、`components/asset-panel/index.vue:86`
2. 左栏少了底部「成品 N · 人工 N」计数；成品/人工两色的来源图标换成了审核状态图标。参考 `MCP:1029,1065`。我们 `components/asset-panel/index.vue:87-92`（底部计数 无）
3. 右栏条目差异：
   - 参考是文字徽标「未配置/配置中/已完成」加「对象实体 · m/n 已映射」；我们只有状态图标（悬停显示「未配置/待补齐/已接通」）和「m/n」。
   - 标签页「对象实体/实体关系」改成了「对象/关系」，标题也没有总数。

   参考 `MCP:1111-1112,1123`。我们 `components/ontology-panel/index.vue:24-27,46-51,76-81`
4. [已知取舍2] 自动灌入开关只剩标题，去掉了订阅状态说明和悬停解释。其中「未订阅将阻止该映射进入发布态」是后果提示，AgentOS 目前也没有这项发布拦截，是否保留待确认。参考 `MCP:1015-1024,1035-1058`。我们 `components/asset-panel/index.vue:119-127`
5. [已知取舍2] 去掉了以下说明性副文字：
   - 头部「草稿可编辑 · …」「… · 只读查看」
   - 左栏「已启用数据集」
   - 右栏「对象实体与实体关系」
   - 右栏底部「加入画布后可建立字段映射」
   - 预览「实例数据预览 · 仅用于映射核对」
   - 连线追踪的默认说明句

   参考 `MCP:993,1003,1097,1107,1111,1126`。我们 `index.vue:434-440`
6. 只读态差异：参考隐藏「清空画布」，加号悬停提示「只读快照不可添加节点」；我们清空按钮显示为禁用，只读时加号没有提示。参考 `MCP:995,1032,1123`。我们 `index.vue:466`、`components/asset-panel/index.vue:105`、`components/ontology-panel/index.vue:90`
7. 预览表头：参考显示「显示名（列名）」，悬停看列名，行数统计在表格下方；我们只显示显示名，统计移到了标题行。参考 `MCP:77-80,1107`。我们 `components/preview-panel/index.vue:24,41-43`
8. [已知取舍1] 视觉：参考的毛玻璃面板、投影和自有配色（teal / indigo / orange）改成 console 主题色，并换用 UButton / UTabs / UAlert。参考 `mapping/mapping-configuration.css` 全文。我们各 `index.module.css`

**E 我们多出来的**
1. 保存冲突（409）有专门的横幅「草稿已被其他人更新」和「重新加载」按钮；参考只显示后端错误文本。参考 `MCP:766-767`。我们 `index.vue:390-392,484-495`
2. 保存问题可以点击定位到画布节点，必要时临时把节点放上画布。参考 `MCP:999`。我们 `index.vue:348-352,508-510`
3. 本体没有发布版本时有空态（「打开历史版本」「返回本体详情」）；加载失败时有「重试」和「返回」。参考 `MCP:983-984`。我们 `index.vue:521-542`
4. 预览失败时单独显示错误和「重试」；参考失败时当成「暂无可预览数据」。参考 `MCP:1107`。我们 `components/preview-panel/index.vue:50-53`
5. 资产行有审核状态图标（已审核通过 / 最新版本待审核 / 已驳回 / 人工无需审核）。参考 无。我们 `components/asset-panel/index.vue:35-44,87-92`
6. 标题带本体名，徽标显示「版本号 + 模式」。参考 `MCP:993`。我们 `index.vue:126,191,434-440`
7. 窄屏（≤900px）下左右栏改成抽屉，头部出现「数据资产 / 本体清单」切换按钮；参考固定三栏。参考 `mapping/mapping-configuration.css:190`。我们 `index.vue:447-464`、`index.module.css:171-202`
8. 空画布有提示句「从左侧加入数据集…」。参考 无。我们 `index.vue:569-571`
9. 加节点后视口平移到新节点，窄屏下自动收起侧栏。参考 `MCP:287-321`。我们 `index.vue:223-248`、`components/mapping-canvas/index.vue:222-227`
10. 站内路由跳走也拦截未保存（onBeforeRouteLeave）；参考只拦截自己的按钮和 beforeunload。参考 `MCP:483-491,940-947`。我们 `index.vue:100-103`、`src/hooks/useFormHelpers.ts:106-112`
11. 资产列表把当前版本已引用的数据集排在最前；参考是成品在前、人工在后。参考 `detail/mapping/mapping-data.ts:275-301`。我们 `index.vue:161-163`
12. 几处小交互：小地图可拖拽和缩放；已连线端口有单独样式；点资产名也能展开字段。参考 `MCP:1103`。我们 `components/mapping-canvas/index.vue:260`、`components/canvas-node/index.vue:160`、`components/asset-panel/index.vue:86`

总计 45 条：A 6、B 10、C 9、D 8、E 12，其中已知取舍 7 条。参考的映射工作台里本来就没有灌入/应用和版本切换，这两点双方一致，没有计入。

## 附录 7　本体网络（72 条）

路径约定：「参考」相对 `OpenOntology/frontend/src/pages/ontology-model/`（标 `backend/` 的相对 `OpenOntology/backend/app/ontologies/`）；「我们」相对 `console/src/routes/ontology/network/`，组件省略 `components/`（标 `AgentOS/` 的为后端）。

**A 功能缺失或入口断**
1. 路径和推演都没有「方向」选择（双向 / 仅正向 / 仅反向），我们固定用后端默认的 both。参考 `OntologyNetworkPage.tsx:745-757,256,291`；我们 `use-network-explorer.ts:269-274,321-326`
2. 推演没有「传播深度」1–4 跳选择，我们写死 3 跳。参考 `OntologyNetworkPage.tsx:801-811`；我们 `use-network-explorer.ts:35,325`
3. 节点详情里的实例字段行不能点。参考点任一字段就切到推演，并预填这个字段。参考 `OntologyNetworkPage.tsx:541-554`；我们 `node-inspector/index.vue:83-88`
4. 未发布本体被禁用，不能勾选。参考可以勾选并读取工作区实时数据。我们的默认勾选和「全选」也只算已发布的。现在新建即有 v0，实际影响面待确认（看还有没有无发布的旧本体）。参考 `OntologyNetworkPage.tsx:106,599,612-633`；我们 `network-view.ts:17-24`、`ops-panel/index.vue:87-98`、`use-network-explorer.ts:183-185`
5. 「本体模型」导航组少了「本体助手」（/agent）入口。是否属于本模块范围待确认。参考 `frontend/src/config/navigation.ts:77-82`；我们 `console/src/constants/platform-catalog.ts:116`

**B 交互或行为不同**
1. 切换分析模式后，画布高亮和叠加节点会消失，切回浏览就回到常态。参考的结果一直叠加，直到点 ✕ 或运行另一种分析。参考 `OntologyNetworkPage.tsx:185-196,304-308`；我们 `use-network-explorer.ts:217-227`、`network-view.ts:53-74`
2. 改数据范围、层级、每类限量或桥接开关，都会清掉路径和推演结果。参考只有提交搜索才清，其他变化会保留结果并叠加到新图。参考 `OntologyNetworkPage.tsx:234-239`；我们 `use-network-explorer.ts:210-215`
3. 推演对象的来源不同。参考固定用画布当前选中的实例（只读框显示「[本体] 类型 · 名称」），换选节点就换对象。我们是表单里独立的实例下拉，和画布选中脱钩。参考 `OntologyNetworkPage.tsx:276-279,771-778`；我们 `analysis-section/index.vue:159-173`、`use-network-explorer.ts:292-300`
4. 参考在画布底部居中有一张分析摘要浮卡：路径数、起点 → 终点、切换路径按钮、直接/间接计数、免责声明和 ✕ 清除。我们的结果只放在右侧操作区。参考 `OntologyNetworkPage.tsx:439-481`；我们 `analysis-section/index.vue:130-154,194-224`
5. 搜索方式不同。参考回车提交才查，L1 也能输入。我们边输边查（300ms 防抖），L1 下输入框禁用。参考 `OntologyNetworkPage.tsx:234-239,673-682`；我们 `ops-panel/index.vue:122-134`、`use-network-explorer.ts:120,165-169`
6. 重新加载时的遮罩不同。参考每次请求清单或图，都会盖上整屏遮罩。我们只在首次没有图时转圈，之后旧图一直可见，只有刷新按钮在转。参考 `OntologyNetworkPage.tsx:385-391`；我们 `canvas-panel/index.vue:38,60,100-102`
7. 图加载失败时，参考在操作区顶部给红色提示，画布照常显示。我们把画布换成错误空态加「重试」。参考 `OntologyNetworkPage.tsx:587-592`；我们 `canvas-panel/index.vue:39,42,104-110`
8. 分析出错时，参考只有一条可关闭的顶部错误，实例详情失败也走这里。我们拆成路径、推演各自的内联提示，详情失败在详情卡里，都不能关闭。参考 `OntologyNetworkPage.tsx:173,579-586`；我们 `analysis-section/index.vue:127,191`、`node-inspector/index.vue:79-82`
9. 详情卡按钮的出现时机不同。参考只对实例显示，并且要等详情加载完；对象类型没有任何按钮。我们实例按钮立即出现，所有节点都有「聚焦」。参考 `OntologyNetworkPage.tsx:513-534`；我们 `node-inspector/index.vue:58-65`
10. 「查找路径」「模拟影响」在没填全时禁用，「拟变更值」要先选属性才能填。参考按钮始终可点，点了给校验提示，有详情时就能填值。参考 `OntologyNetworkPage.tsx:242-249,280-283,758,797,812`；我们 `analysis-section/index.vue:124,185,188`
11. 分析激活时，参考把所有 relation 边都染橙，路径模式也一样。我们只染推演结果里的边。参考 `network/networkGraphOption.ts:276-285`；我们 `network-graph-option.ts:237-247`
12. 参考所有边都有箭头，包括包含边和桥接边。我们只给 relation 和 schema_relation 加箭头。参考 `network/networkGraphOption.ts:398`；我们 `network-graph-option.ts:253`
13. 悬停显示边标签：参考只对 relation 和 bridge，我们 schema_relation 也显示。参考 `network/networkGraphOption.ts:338`；我们 `network-graph-option.ts:268`
14. 渲染器不同。参考 120 个节点以内用 SVG，超过才用 canvas；我们一律用 canvas。参考 `network/NetworkCanvas.tsx:225-226`；我们 `network-canvas/index.vue:198`
15. 工具条缩放步长：参考 1.18，我们 1.2。参考 `OntologyNetworkPage.tsx:356,360`；我们 `canvas-panel/index.vue:11`

**C 数据与状态**
1. 配色口径不同。参考按本次返回的本体顺序取色，10 色循环，勾选变化会换色。我们按总览里已发布本体的固定顺序取 8 色，超出的归为灰色「其他 N 个」。参考 `network/networkModel.ts:20-26,710-720`；我们 `network-model.ts:19-25,745-759`、`use-network-explorer.ts:109-112`
2. 叠加节点只在当前模式生效。切模式后，图里没有的节点会让选中节点、起终点、推演实例被静默清空，切回也找不回。参考选中节点还会去路径和推演结果里找。参考 `OntologyNetworkPage.tsx:150-156`；我们 `use-network-explorer.ts:217-227,349-354`
3. 刷新拿不到最新计数。参考刷新后 3 秒内的请求带 `fresh=true`，绕过实例计数缓存。我们只是重发请求，后端总览有 60 秒缓存，也不支持 fresh。参考 `OntologyNetworkPage.tsx:95,126,310-313`；我们 `use-network-explorer.ts:171-174`、`console/src/http/ontology/network.ts:16-18`、`AgentOS/ontology_runtime/api.py:638-646`
4. 同名桥接的匹配规则不同。参考把技术名或显示名做 NFKC + casefold 归一化后用并查集分组，边标签是「同名类型」。我们后端只认显示名完全相同，边标签是「同名」。参考 `backend/network/service.py:43,187-258`；我们 `AgentOS/ontology_runtime/network.py:273-310`
5. 搜索匹配的字段不同。参考匹配 id、external_id、properties、computed；我们匹配 instance_key、primary_key_value、properties。参考 `backend/agent_runtime/graph_service.py:261-270`；我们 `AgentOS/ontology_runtime/network.py:208-215`
6. 版本口径没有固定。参考的实例详情、路径、推演都带上建图时所用发布的 releaseId。我们不传，后端详情接口不收，paths/impact 收了也不用，始终读当前发布。参考 `OntologyNetworkPage.tsx:170-171,259,293`；我们 `use-network-explorer.ts:67,269-274,321-326`、`AgentOS/ontology_runtime/api.py:676-731`
7. 参考按参数缓存 30 秒，切回之前的组合立即出图，不重新请求。我们每次变化都重新请求。参考 `OntologyNetworkPage.tsx:93-100,118-132`；我们 `use-network-explorer.ts:142-169`
8. 参考后端一次最多 12 个本体，超过就报错；我们没有上限。参考 `backend/network/service.py:34,337-338`；我们 `AgentOS/ontology_runtime/api.py:649-673`
9. 没有数据时，参考统计和表头始终显示数字（0）。我们统计显示「—」，表头隐藏。参考 `OntologyNetworkPage.tsx:319-325,346-347`；我们 `ops-panel/index.vue:25-36`、`canvas-panel/index.vue:23-29`
10. 桥接图例：参考只要开启桥接就显示；我们只在图里确实有桥接边时显示。参考 `OntologyNetworkPage.tsx:431-435`；我们 `canvas-panel/index.vue:35,125-128`
11. 图例：参考常驻；我们只在画布有节点时显示。参考 `OntologyNetworkPage.tsx:421-437`；我们 `canvas-panel/index.vue:120`
12. 刷新后，我们自动剔除已不存在的已选本体。参考保留这些 id，用「本体不存在」错误提示。参考 `OntologyNetworkPage.tsx:615`；我们 `network-view.ts:27-30`

**D 文案与视觉**
1. 数据范围每行缺第二行信息：「领域 · 类型 N · 实例 N」和错误文字。我们只显示名称和版本，错误收进图标的 tooltip。参考 `OntologyNetworkPage.tsx:628-631`；我们 `ops-panel/index.vue:77-85`
2. 发布徽标：参考是「已发布 vN」/「未发布·实时」徽章，我们是纯文本「vN」/「未发布」。参考 `OntologyNetworkPage.tsx:624-626`；我们 `ops-panel/index.vue:85,95`
3. 统计项不同。参考是 平台本体 / 本次加载 N 个 / 对象类型 / 实例总量 / 桥接组 / 已加载节点。我们少了「平台本体」，多了「边」，还加了「统计」组标题。参考 `OntologyNetworkPage.tsx:822-836`；我们 `ops-panel/index.vue:25-36,142-154`
4. 加载提示没有文字。参考有「正在构建全局图谱…」「正在加载本体清单…」「加载实例详情…」，我们只有转圈或骨架屏。这属于操作反馈，不在取舍 2 范围内。参考 `OntologyNetworkPage.tsx:388,514,607`；我们 `canvas-panel/index.vue:100-102`、`ops-panel/index.vue:60-62`、`node-inspector/index.vue:76-78`
5. 推演文案改了：拟议变更对象 / 字段 / 拟议新值 / 只读推演，变成 实例 / 属性 / 拟变更值 / 模拟影响。placeholder「仅模拟，不写入真实数据」被改成「输入新值」，按取舍 2 应保留。参考 `OntologyNetworkPage.tsx:772,780,796-798,814`；我们 `analysis-section/index.vue:159,174,184-188`
6. 路径文案改了：「起点实例 / 终点实例（与起点同本体）/ 方向」变成「起点 / 终点」。选项「[本体] 类型 · 名称」变成名称加描述「本体 · 类型」。参考 `OntologyNetworkPage.tsx:711,720,727`；我们 `analysis-section/index.vue:93,108`、`network-view.ts:40-50`
7. 路径结果文案：「找到 N 条候选路径」「当前深度内没有找到路径」变成「找到 N 条路径」「N 跳内没有找到路径」，并且少了「起点 → 终点」那一行。参考 `OntologyNetworkPage.tsx:446-448`；我们 `analysis-section/index.vue:131-133`
8. 推演结果少了「只读关联影响预演」标题和「· 未写入真实数据」。参考 `OntologyNetworkPage.tsx:468-470`；我们 `analysis-section/index.vue:195-197`
9. 详情卡内容不同：
   - 实例：少了「实例字段 N 项」小标题，每行的技术名只放在悬停提示里。
   - 对象类型：「N 个实例 + 说明（空时显示『该对象类型暂无说明』）+ 技术名」变成三行定义列表。
   - 副标题从「对象类型 · 本体」变成「本体 · 类型名」。
   参考 `OntologyNetworkPage.tsx:485-510,535-555`；我们 `node-inspector/index.vue:14-29,47-56,83-88`
10. 详情卡按钮：「模拟影响（只读推演）」改成「模拟影响」，「聚焦当前节点」改成「聚焦」。参考 `OntologyNetworkPage.tsx:526-532`；我们 `node-inspector/index.vue:62,64`
11. 详情卡位置：参考贴右侧、上下撑满（宽 300）；我们在右上角、按内容高度（宽不超过 280）。参考 `OntologyNetworkPage.tsx:484`；我们 `node-inspector/index.module.css:1-14`
12. 空态标题改了：「请选择要查看的本体」→「选择本体后显示网络」，「没有可展示的图数据」→「没有可展示的节点」，「平台还没有任何本体。」→「还没有本体」。参考 `OntologyNetworkPage.tsx:397,409,610`；我们 `canvas-panel/index.vue:113,117`、`ops-panel/index.vue:67`
13. 截断提示：参考是画布左上角的浮动小标签，我们是画布顶部的通栏 UAlert。参考 `OntologyNetworkPage.tsx:415-419`；我们 `canvas-panel/index.vue:78-85`
14. 图例：少了标题「图例（按本体着色）」和每项的「未发布」徽标；桥接项「同名类型桥接（启发式）」改成「同名桥接」。参考 `OntologyNetworkPage.tsx:421-436`；我们 `canvas-panel/index.vue:120-129`
15. 画布表头：参考在卡片内并带图标，K 组桥接大于 0 才显示。我们标题在卡片外，开了桥接就显示（含 0），措辞是「K 桥接组」。参考 `OntologyNetworkPage.tsx:338-349`；我们 `canvas-panel/index.vue:23-29,55-57`
16. 右栏少了「操作区」卡头标题。参考 `OntologyNetworkPage.tsx:571-576`；我们 `index.vue:54`
17. 每类限量：标签「每类限量」改成「每类实例」，下拉改成分段按钮，L1 时标签置灰。参考 `OntologyNetworkPage.tsx:653-663`；我们 `ops-panel/index.vue:114-117`
18. 桥接开关文案「同名类型桥接」改成「同名桥接」。参考 `OntologyNetworkPage.tsx:667`；我们 `ops-panel/index.vue:119`
19. 搜索 placeholder「搜索实例、主键或字段值」被改成「搜索实例」，按取舍 2 应保留。参考 `OntologyNetworkPage.tsx:676`；我们 `ops-panel/index.vue:127`
20. [已知取舍2] 去掉的说明性文字：操作区副标题、桥接说明行、L1/L2 悬停说明、浏览模式说明句、「跨本体寻路…」提示、两个空态的说明句。参考 `OntologyNetworkPage.tsx:345,398-399,410,574,646,668,702-706,762-765`；我们 `analysis-section/index.vue:85`、`ops-panel/index.vue:110-121`
21. [已知取舍1] 视觉改为 console 风格：去掉边的端点渐变、节点投影、悬停青色发光、画布点阵底纹、卡片阴影，页面不再贴边。参考 `network/networkGraphOption.ts:245-247,296-312,383-388`、`network/NetworkCanvas.tsx:232-236`、`OntologyNetworkPage.tsx:52,330-334`；我们 `network-graph-option.ts:198-204,233-235,301-304`、`index.module.css:1-10`
22. 工具条：「适应画布」的图标从 locate-fixed 换成 maximize；刷新按钮的 aria 从「刷新本体清单」改成「刷新」。参考 `OntologyNetworkPage.tsx:352,364-367`；我们 `canvas-panel/index.vue:59-70`
23. 节点 tooltip：实例的类型一栏参考写「实例」，我们写对象类型名。参考 `network/networkGraphOption.ts:264`；我们 `network-graph-option.ts:222`
24. 空值显示：参考是「空值」，我们是「—」。参考 `OntologyNetworkPage.tsx:55`；我们 `network-view.ts:105`

**E 我们多出来的**
1. 推演结果明细：按变更 / 直接 / 间接分组，每组先显示 8 条可展开，点一条就定位并选中节点，还显示「属性：旧值 → 新值」。我们 `analysis-section/index.vue:194-224`、`network-view.ts:91-101`
2. 路径结果列表：只有一条路径也列出，并显示途经节点的名称链。我们 `analysis-section/index.vue:130-154`、`network-view.ts:77-80`
3. 实例下拉可搜索、虚拟滚动，不经画布也能选起终点和推演对象。我们 `analysis-section/index.vue:94-106,159-173`
4. L1 下进入路径或推演时，提示「当前层级没有实例节点」并给「切到 L2」按钮。我们 `analysis-section/index.vue:48,86-89`
5. 工具条加了「聚焦当前节点」按钮。我们 `canvas-panel/index.vue:71-73`
6. 选中节点有深色描边。参考定义了这个样式，但从未生效。参考 `network/networkGraphOption.ts:99-105`；我们 `network-graph-option.ts:67-74,178`
7. 搜索时后端额外展开属性节点（每个命中实例最多 6 个），详情卡对属性节点显示「值」。参考 `backend/agent_runtime/graph_service.py:251-283`；我们 `AgentOS/ontology_runtime/network.py:232-262`、`node-inspector/index.vue:31-35`
8. 失败可重试：总览、图、详情各自有重试按钮。参考总览失败时直接当成「平台还没有任何本体」。我们 `ops-panel/index.vue:63-66`、`canvas-panel/index.vue:104-110`、`node-inspector/index.vue:79-82`
9. 自己实现的标签防重叠，悬停时显示被隐藏的标签。我们 `network-model.ts:644-713`、`network-graph-option.ts:162-163,219`
10. 碰撞消解加了大图网格粗筛和占位面积上限缩放，节点位置会和参考不同。我们 `network-model.ts:452-455,516-525,607-641`
11. 分栏：宽度存 localStorage、支持键盘调整、760px 以下改上下排列；最小宽度 40% / 20%，右栏最大 55%（参考是 48% / 24%，不持久）。参考 `hooks/useSplitLayout.tsx:11-45`；我们 `index.vue:10-18,22-33,42-49`
12. 图请求 300ms 防抖并丢弃过期响应；画布尺寸停止变化 150ms 后再重排；只按节点和边的 id 判断要不要重排。我们 `use-network-explorer.ts:165-169`、`network-canvas/index.vue:56-87`
13. 平移超过 4px 后松手不算点空白，不会误清选中。我们 `network-canvas/index.vue:43,118-126`
14. 数据范围每行前加了本体色点，「全选」「清空」在不可用时禁用。我们 `ops-panel/index.vue:54-56,78`
15. 实例详情按节点缓存。我们 `use-network-explorer.ts:42-81,302`
16. 布尔类型的拟变更值也接受「是 / 否」。我们 `network-view.ts:125-126`
17. tooltip 内容做了 HTML 转义。我们 `network-graph-option.ts:139-144,283-288`

总计 72 条：A 5、B 15、C 12、D 24、E 17。其中已知取舍 2 条（D20 取舍2、D21 取舍1），待确认 2 条（A4、A5）。关于自动刷新：两边都不轮询，也都不在切回标签页时重拉，没有差异。关于跳转：两边网络页都没有跳到详情、图谱、映射的入口，没有差异。
