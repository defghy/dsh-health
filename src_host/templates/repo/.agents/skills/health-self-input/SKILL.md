---
name: health-self-input
description: 录入患者自述，包含但不限于：病史/症状/饮食
disable-model-invocation: true
---

# 录入自述

`/health-self-input`后会包含以下信息：
  - 当前患者：$currPatient
  - 当前患者key：$currPatientKey

此时返回给用户信息：`你好，请提供 病史/症状/饮食 等信息，我来负责记录`。

## 后续步骤

1. 确定本次录入的患者。用户未指定时使用 `$currPatient` 和 `$currPatientKey`。指定了患者时从 `user.json` 匹配。生成：
  - $patient
  - $patientKey
2. 读取 `types/health.ts`，根据用户输入生成同一患者的记录数组 `$reports`。脚本会生成每条记录的 `id` 和自述的 `createdAt`。
  - $reports: 类型`HealthReport[]`，按时间划分单条
    - 同一时间(范围)为单条数据，比如：`中午吃了：包子，油条，豆浆`
    - 当用户提供了多个时间(范围)，此时按多条数据处理。比如：`中午吃了...；晚上吃了...；`
  - 病史、症状按 `SelfReport`。
  - 饮食按 `DietReport`，排除未说明具体食物的条目（如商务套餐）及日用品、药品等非食物。
  - 时间使用本地时间 `YYYY-MM-DD HH:mm`。必要信息不明确时先追问。没有可录入的记录时跳过脚本。
3. 从仓库根目录执行以下命令。将 `$reports` 序列化为 JSON，按当前 Shell 的规则安全引用各参数。

   ```sh
   node .agents/skills/health-self-input/scripts/update_self.ts --patient-key "$patientKey" --reports "$reports"
   ```

4. 脚本按类型将记录追加到 `users/<patientKey>/self.json` 和 `users/<patientKey>/diet.json`。执行成功后再告知用户已记录。
