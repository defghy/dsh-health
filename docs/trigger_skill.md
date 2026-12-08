希望实现一个功能：TabUploadMed

$health：github的repo路径

用户选择本地目录的一个图片，或者pdf，或者其他文档。会拷贝文件到目录，并发起一次agent对话`$upload_parse_chat`，具体步骤
- 选中的文件拷贝一份到$health/raw
- 判断是否存在执行中的`$upload_parse_chat`，存在直接返回，不存在时
    - 以$health为工作目录，发起一次agent对话`$upload_parse_chat`，主要动作
        - 触发一个skill
            - 提示词：`/health-parse-files 处理以下资料：$file1, $file2, ...`
            - skill就在`$health/.agents/skills/`下
        - 能够追踪`$upload_parse_chat`进度，知道是否完成，并把状态显示在界面上
