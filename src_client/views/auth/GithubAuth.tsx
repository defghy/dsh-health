import React, { useId } from 'react'
import type { Translate } from '@client/components/Controls'

export function GithubAuth({ t, busy, onAuthorize }: { t: Translate; busy: boolean; onAuthorize: (pat: string) => void }) {
  const formName = useId()
  const [form] = AntForm.useForm()

  function submit({ pat }: { pat: string }) {
    onAuthorize(pat)
    form.resetFields()
  }

  return (
    <AntForm
      className="health-form"
      name={formName}
      form={form}
      onFinish={submit}
      footer={(
        <div className="health-actions">
          <AntButton type="submit" color="primary" disabled={busy}>{t(`绑定`)}</AntButton>
          <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">{t(`没有？创建PAT`)}</a>
        </div>
      )}
    >
      <AntForm.Item
        name="pat"
        label={t(`GitHub 个人访问令牌（PAT）`)}
        rules={[{ required: true, whitespace: true, message: t(`请输入个人访问令牌。`) }]}
        description={<p className="health-muted">{t(`Host 会在验证通过后在本机保存 PAT。仓库同步需要 Contents 读写权限。`)}</p>}
      >
        <AntInput className="health-input" name="pat" type="password" autoComplete="off" disabled={busy} />
      </AntForm.Item>
    </AntForm>
  )
}
