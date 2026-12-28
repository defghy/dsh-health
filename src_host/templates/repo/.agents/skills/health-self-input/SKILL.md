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

1. 根据用户提示词，确定患者：$patient $patientKey。
  - 用户未指定患者：使用 `$currPatient` 和 `$currPatientKey`
  - 用户指定了患者：从 `user.json` 匹配最接近的 `$patient`，取患者的 `key` 作为 `patientKey`。
2. 读取 `types/health.ts`，根据用户输入生成 `$reports`。
  - $reports: 类型为`FileReport[]`
  - 病史、症状：类型为`SelfReport`。
    - startTime, endTime: 根据用户输入判断
  - 饮食：`DietReport`，需要排除掉干扰项：
    - 内容无具体食物的，比如：商务套餐；
    - 非食物，比如 日用品，药品
3. 从仓库根目录执行以下命令。将 `$reports` 序列化为 JSON，按当前 Shell 的规则安全引用，作为一个参数传入。

   ```sh
   node .agents/skills/health-parse-files/scripts/update_health.mts --report "$report"
   ```

4. 脚本会将记录追加到 `users/<patientKey>`。执行成功后再告知用户已记录。
