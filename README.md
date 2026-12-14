# 医疗报告（DSH Health 插件）

通过「医疗报告管理」面板收集医疗报告，同步到个人 GitHub 私有仓库，供智能体参考，辅助诊断。

# 使用

1. dsh安装plugin: `dsh-health`
2. 按照指引将本人github权限(pat)授权给`dsh-health`，创建私人项目
3. 患者新建，管理
4. 选择要上传的医疗报告
5. 在agent中提问

# 开发

`npm run dev`

## web启动dsh

这种方式便于`win + wsl`开发，刷新页面就能得到新的效果。app方式对wsl支持的不好

```sh
 npx @deepseek-ai/dsh@0.2.2-rc.5 plugin --profile web add -w link:/home/hy911/project/defghy/dsh-health
 npx @deepseek-ai/dsh@0.2.2-rc.5 web
```
