# 医疗资料仓库

当前仓库保存多名患者的医疗资料，包括但不限于：病历；检查报告；检验报告；处方；等

# 目录说明

详见：`docs/health_repo_catalog.md`

# 资料引用原则

## 指定患者

- 当用户提问指定了患者时，从`user.json`获取最接近的`$userKey`。之后只读取`users/$userKey`下的内容作为参考

- 非必要不要读取`users/$userKey/raw`，原始资料多为图像资料，其内容大部分已经抽取到json文件