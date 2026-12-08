---
name: health-parse-files
description: 用于将医院检查(病历，处方，检查检验报告)，解析为json格式化数据。
---

# 报告文件解析

用户需要指定
- $files: 需要解析的资料列表，格式可能是 图片；pdf；
- $currPatientName: 当前患者 中文名
- $currPatientKey: 当前患者 英文名

# 执行过程

针对 $files 中每一张图片 $file，执行以下流程，可以并行

1. `$file`转换为json

读取资料：`references/health.ts`。将`$file`转换为最接近的`HealthReport`类型json：$fileJson

说明
- $patientName：资料中如果没有，可以使用 $currPatientName
- $patientKey：资料中如果没有，可以使用 $currPatientKey

2. json数据写入

执行写入脚本：`node scritps/addData.js $file $fileJson`