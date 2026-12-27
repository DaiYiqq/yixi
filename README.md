# 亿析

公开视频链接解析。贴上链接，拿到原平台给出的文件地址。不转码，软件本身不限速。

网页：<https://daiyiqq.github.io/yixi/>

源码：<https://github.com/DaiYiqq/yixi>

## 开发者

- 开发者：戴亿（DaiYi）
- Twitter（𝕏）：[@daiyi_520](https://x.com/daiyi_520)
- Telegram：[@daiyi_520](https://t.me/daiyi_520)

## 打开时先看声明

网页、安卓和苹果都一样。第一次打开先显示开发者和免责声明。

- 点「同意」进入软件，选择会记在这台设备上。
- 点「不同意」退出。网页如果被浏览器拦住关不掉，会停在「已退出」，不再提供解析。安卓会关闭应用，苹果会退出应用。

## 重要说明

GitHub Pages 是免费静态网站，只能放页面，不能运行亿析的解析服务。解析要向各个平台要地址，还要处理防盗链，这些必须在你自己的电脑或服务器上跑。

所以：

- `https://daiyiqq.github.io/yixi/` 是项目主页、声明和安装说明。
- 真正解析请在本仓库里启动服务，见下面「自己运行」。

## 自己运行

需要 Node.js 20 以上。YouTube 等兜底解析还需要本机的 [yt-dlp](https://github.com/yt-dlp/yt-dlp)。

```bash
git clone https://github.com/DaiYiqq/yixi.git
cd yixi
npm install
npm run dev
```

浏览器打开 `http://127.0.0.1:8080/`。

生产构建：

```bash
npm run build
npm run preview
```

## 发布文件和 GitHub 签名

安装包在 [Releases](https://github.com/DaiYiqq/yixi/releases)。

- `yixi.apk`：安卓安装包，用发布流程里生成的证书签名，方便直接安装。
- `yixi.ipa`：未经过苹果签名的安装包。GitHub 和苹果不是同一套证书，免费仓库发不出能直接装进 iPhone 的苹果签名。这个包要你用自己的 Apple ID 自签，步骤在下面。
- 每个安装包都会附上 GitHub Artifact Attestation。这是 GitHub 用自己的身份给「这个文件确实由本仓库的发布流程打出来」做的签名。

在电脑上核对 GitHub 签名：

```bash
gh attestation verify yixi.apk --repo DaiYiqq/yixi
gh attestation verify yixi.ipa --repo DaiYiqq/yixi
```

`gh` 需要 2.62 或更新版本。核对通过，说明文件没有被中途换掉。

## 安卓安装

1. 打开 [Releases](https://github.com/DaiYiqq/yixi/releases)，下载 `yixi.apk`。不要从别的网盘或私聊里下同名包。
2. 用系统自带的文件管理找到这个文件。如果浏览器提示「可能有风险」，先确认你下的是上面这个仓库。
3. 允许安装未知来源应用。不同系统入口不一样：
   - 原生安卓：设置 → 应用 → 特殊应用权限 → 安装未知应用，给当前使用的浏览器或文件管理打开权限。
   - 华为 / 荣耀：设置 → 安全 → 更多安全设置 → 安装外部来源应用。
   - 小米：设置 → 隐私保护 → 特殊权限设置 → 安装未知应用。
   - 也可以等系统弹出「禁止安装」时，点设置，只给这一次用的那个应用打开权限。
4. 点 `yixi.apk`，按提示安装。如果提示签名冲突，先卸掉旧的亿析再装。
5. 打开亿析，阅读开发者和免责声明。同意后进入。不同意会直接退出。
6. 应用里打开的是项目页面。要解析视频，请按上面的「自己运行」在电脑上启动服务，手机和电脑在同一网络时，用电脑的局域网地址访问，例如 `http://192.168.1.8:8080/`。

卸载：长按图标，卸载。或者到设置 → 应用里找到亿析。

## 苹果自签名

iPhone 只安装用 Apple ID 签过的应用。本仓库的 `yixi.ipa` 故意不带苹果签名，方便你换成自己的签名。免费 Apple ID 签出来的应用大约 7 天后要重签一次。付费开发者账号是一年。

下面用 Sideloadly。Windows 和 Mac 都可以。AltStore 也可以，思路一样：用你的 Apple ID 签名，再装进手机。

1. 在电脑安装 [Sideloadly](https://sideloadly.io/)。
2. iPhone 用数据线连上电脑。手机上点「信任这台电脑」，并输入锁屏密码。
3. 从 [Releases](https://github.com/DaiYiqq/yixi/releases) 下载 `yixi.ipa`。
4. 打开 Sideloadly。把 `yixi.ipa` 拖进去。Apple ID 填你自己的，不要填别人的。
5. 点 Start。Sideloadly 会用你的 Apple ID 签名并安装。首次使用可能会要求去 [appleid.apple.com](https://appleid.apple.com) 打开双重认证或生成 App 专用密码，按它的提示做。
6. 装好后先不要急着点开。到 iPhone：设置 → 通用 → VPN 与设备管理（有的系统叫「设备管理」或「描述文件与设备管理」），点你的 Apple ID，再点「信任」。
7. 回到主屏幕打开亿析。先看开发者和免责声明。同意进入，不同意退出。
8. 七天左右如果打不开，用同一台电脑和同一个 Apple ID 再签一次。不要换 Apple ID，否则系统会把它当成另一个开发者的应用。

不要用来路不明的「企业签名」或「共享证书」。那些证书随时失效，也有被换包的风险。只签本仓库 Releases 里、并且能通过上面 `gh attestation verify` 的那个 ipa。

## 能解析什么

国内：哔哩哔哩、抖音、快手、小红书、微博、西瓜、头条、皮皮虾、微视、AcFun、网易云音乐。

国际：YouTube、TikTok、Instagram、Threads、X、Facebook、Reddit、Twitch、Kick、Vimeo、Dailymotion、SoundCloud、TED、Bluesky、Telegram、Pinterest 等公开页面。

会员、加密和必须登录才能看的内容会说明原因，不会给一个假文件。

## 免责声明

亿析只根据你主动粘贴的公开链接，尝试解析平台已经公开的文件地址。本项目不存储视频和音频，不提供会员破解、登录绕过或付费内容的获取方式。

你应自行确认对内容拥有下载或使用的权利。因使用本项目产生的版权、隐私、账号或法律后果，由使用者自行承担。开发者不对解析失败、链接失效或第三方平台变更负责。

## 许可

[MIT](LICENSE)。版权归戴亿（DaiYi）。
