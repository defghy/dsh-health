# DSH Health 插件

整合医院检查资料，将资料同步到个人私有github项目中，为agent提供参考文档

# 使用

1. dsh安装plugin: `dsh-health`
2. 按照指引将本人github权限(pat)授权给`dsh-health`，创建私人项目
3. 患者新建，管理
4. 点击按钮选择医疗资料
5. 在agent中提问

# 开发

`npm run dev`

## web启动dsh

这种方式便于`win + wsl`开发，刷新页面就能得到新的效果。app方式对wsl支持的不好

```sh
 npx @deepseek-ai/dsh@0.2.2-rc.5 plugin --profile web add -w link:/home/hy911/project/defghy/dsh-health
 npx @deepseek-ai/dsh@0.2.2-rc.5 web
```
