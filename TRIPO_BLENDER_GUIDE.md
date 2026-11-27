# 《阿拉丁：星夜神灯》Tripo 3D 建模 → Blender 绑骨 → Mixamo 动作实操指南（Step 3–4）

本目录已经为你把第 2 步生成的多视图设定图自动切割成了**纯白底 `1024×1024` 标准方图**（`assets_for_tripo/`），可以直接按下面流程上传到 **Tripo Studio**、在 **Blender** 中绑骨，最后无缝替换进本项目的 `public/models/`。

---

## 一、已自动裁好的上传素材清单（`assets_for_tripo/`）

| 角色 / 道具 | 上传路径 | 推荐 Tripo 模型 | 上传说明 |
| :--- | :--- | :--- | :--- |
| **阿拉丁（常服）** | `assets_for_tripo/aladdin/{front,back,left,right}.png` | **Tripo P2.0** | 4 槽位全传；开启四边面重拓扑，目标面数 `15k–22k` |
| **星夜灯神** | `assets_for_tripo/genie/{front,three_quarter,side}.png` | **Tripo P2.0** / `v3.1` | 传 3 张；腰部以下已收束成星雾锥体，**无需腿骨** |
| **丝路公主** | `assets_for_tripo/princess/{front,back,right,left_mirrored}.png` | **Tripo P2.0** | `left_mirrored.png` 已自动水平镜像，保证左右对称 |
| **马格里布魔法师** | `assets_for_tripo/magician/{front,back,right,left_mirrored}.png` | **Tripo P2.0** | `left_mirrored.png` 已自动镜像；第 4 章小贩复用此模型换材质 |
| **破旧青铜神灯** | `assets_for_tripo/props/oil_lamp.png` | **Tripo v3.1** | 单图精模（第 2/3/4 章核心特写道具） |
| **蓝宝石魔戒** | `assets_for_tripo/props/magic_ring.png` | **Tripo v3.1** | 单图精模；进 Blender 给宝石单独加自发光材质 |
| **波斯飞天魔毯** | `assets_for_tripo/props/flying_carpet_uv.png` | **无需进 Tripo** | 已自动裁成正俯视 UV 贴图并接入 `public/textures/` |

---

## 二、Tripo 导出到 Blender 的关键设置

1. **导出格式**：选择 `.glb` 或 `.fbx`（带贴图）。如果用 **Auto Rig Pro**，优先导出 `.glb`（尺寸更准）。
2. **Blender 规范比例**：
   * 选中角色模型，将脚底踩在世界原点 `Z = 0`，整体高度统一缩放到 **阿拉丁 `1.65m`、公主 `1.60m`、魔法师 `1.88m`、灯神 `2.40m`**。
   * 执行 `Ctrl + A → All Transforms` 应用缩放与旋转。
3. **面数与贴图瘦身**：
   * 打开 `Modifiers → Decimate` 检查单角色总三角面数保持在 `25k` 以下。
   * 将漫反射贴图压缩到 `1024×1024`（WebP 或 JPEG），法线/粗糙度贴图可用 `512×512`。

---

## 三、Blender + Auto Rig Pro 绑骨 & Mixamo 动作衔接

1. **Auto Rig Pro 快速绑骨**：
   * 在 Blender 侧边栏打开 **Auto-Rig Pro → Smart**，依次在模型上点出下巴、手腕、手肘、膝盖（灯神不需要膝盖）、脚踝标记点，点击 **Go!** 自动生成对称骨架并点击 **Match to Rig**。
   * 在 `Skin` 面板全选网格 + 骨架执行 **Bind**。
   * **小技巧**：阿拉丁第 3 章“换上星光华服”只需要在常服肩膀上加一个披风子物体并绑定到 `chest` 骨骼，不必重做一套骨架。
2. **从 Adobe Mixamo 获取动作**：
   * 导出纯静止角色 `.fbx` 上传到 [mixamo.com](https://www.mixamo.com/)（或用 Mixamo 动作库导出纯骨架动画 `.fbx` 后在 Blender 用 Auto-Rig Pro 的 **Remap** 面板一键重定向）。
   * 本作全五章只需准备以下 6 个动作即可全覆盖：
     * 主角阿拉丁：`Idle`、`Walk`、`Run`、`PickUp`、`Sitting`
     * 公主：`Idle`、`Sitting`
     * 魔法师：`Idle`、`CastSpell`、`Sleeping / Fall`
     * 灯神：直接在 Blender 给脊柱+下摆烟雾尾 K 一个柔和上下浮动 + 张臂呼吸循环即可
3. **导出最终 `.glb`**：
   * `File → Export → glTF 2.0 (.glb)`，勾选 **Include Selected Objects**、**Apply Modifiers**、**Animation**，开启 **Compression (Draco)**。

---

## 四、一键替换进当前 Three.js 游戏

当前工程已经内置了 **自动替换加载器**（`src/core/modelLoader.ts`）：
* 目前在未放 `.glb` 时，游戏会自动使用风格化程序化 3D 模型运行，保证你可以立刻游玩全五章；
* 你只要把 Tripo / Blender 导出的模型按下面命名放进 `public/models/` 目录并刷新浏览器，游戏就会**自动加载你的真实高精度 `.glb` 模型**：
  * `public/models/aladdin.glb`
  * `public/models/genie.glb`
  * `public/models/princess.glb`
  * `public/models/magician.glb`
  * `public/models/lamp.glb`
