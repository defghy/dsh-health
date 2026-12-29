# Health 项目目录

插件新建或下载项目时会自动安装依赖。手动克隆或下载后，在仓库根目录执行 `pnpm install`，安装图片、PDF 和电子表格处理依赖。

```text
health/                          # Health 项目的 Git 仓库根目录
├── AGENTS.md                    # 向代理说明仓库用途和目录结构
├── package.json                 # skill脚本的 npm 依赖
├── user.json                    # 保存患者档案列表，每条档案包含患者标识 key 和姓名 name
├── rawfiles.json                # 按原始文件名记录解析状态；失败原因；拍摄时间（可选）
├── raw/                         # 暂存上传后待处理的医疗资料原件
├── users/                       # 所有患者资料放在此文件夹
│   └── <patientKey>/            # 单个患者的个人目录，目录名对应 user.json 中的 key
│       ├── raw/                 # 该患者的资料原件，可能已压缩
│       ├── lab.json             # 检验报告，如血常规和生化检验
│       ├── exam.json            # 检查报告，如超声和影像检查
│       ├── record.json          # 就诊病历，如主诉、诊断和处理意见
│       ├── self.json            # 患者手动录入的自述
│       ├── diet.json            # 患者手动录入的饮食
│       └── prescription.json    # 处方，如药品名称、用量和用法
├── scripts/tools.mts            # Host 和技能共用的 JSON 数组和日期时间工具
├── types/health.ts              # 技能共用的健康数据类型
├── .cache/                      # 本地缓存，不纳入 Git 版本管理
│   ├── xlsx/                    # 电子表格的工作簿 JSON，归档成功后清理
│   └── pdf/                     # PDF 拆分结果(文本，图片)目录，用于agent读取
└── .agents/                     # 保存项目级代理资源
    └── skills/                  # 保存此项目可用的代理技能
        ├── health-parse-files/  # 医疗原件解析和归档说明及脚本
        └── health-self-input/   # 患者自述和饮食录入说明及脚本
```

## 报告存储格式

患者目录下的 报告json 文件，使用类似`JSONL`的标准json。写入时每条报告占一行，嵌套字段保持在同一行。空数组写为 `[]`。
