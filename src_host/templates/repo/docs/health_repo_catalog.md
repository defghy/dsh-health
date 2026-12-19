# Health 项目目录

插件新建或下载项目时会自动安装依赖。手动克隆或下载后，在仓库根目录执行 `pnpm install`，安装图片裁剪和压缩所需的 `sharp`。

```text
health/                          # Health 项目的 Git 仓库根目录
├── AGENTS.md                    # 向代理说明仓库用途和目录结构
├── package.json                 # 归档脚本的 npm 依赖
├── user.json                    # 保存患者档案列表，每条档案包含患者标识 key 和姓名 name
├── rawfiles.json                # 按原始文件名记录解析状态、失败原因和可选的拍摄时间 exifCreateDate（YYYY-MM-DD HH:mm:ss）
├── raw/                         # 暂存上传后待处理的医疗资料原件
├── users/                       # 按患者标识存放已归档的医疗资料
│   └── <patientKey>/            # 单个患者的归档目录，目录名对应 user.json 中的 key
│       ├── raw/                 # 该患者的归档文件，JPEG 图片可能已压缩
│       ├── lab.json             # 检验报告，如血常规和生化检验
│       ├── exam.json            # 检查报告，如超声和影像检查
│       ├── record.json          # 就诊病历，如主诉、诊断和处理意见
│       └── prescription.json    # 处方，如药品名称、用量和用法
├── types/health.ts              # 技能共用的健康数据类型
└── .agents/                     # 保存项目级代理资源
    └── skills/                  # 保存此项目可用的代理技能
        └── health-parse-files/  # 提供医疗原件解析和归档所需的说明和脚本
```
