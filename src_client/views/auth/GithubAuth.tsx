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
          <AntButton type="submit" color="primary" disabled={busy}>{t('authorize')}</AntButton>
          <a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noreferrer">{t('createFineGrainedPat')}</a>
          <a href="https://github.com/settings/tokens/new?description=DSH%20Health" target="_blank" rel="noreferrer">{t('createClassicPat')}</a>
        </div>
      )}
    >
      <AntForm.Item
        name="pat"
        label={t('pat')}
        rules={[{ required: true, whitespace: true, message: t('patRequired') }]}
        description={<p className="health-muted">{t('patPermissions')}</p>}
      >
        <AntInput className="health-input" name="pat" type="password" autoComplete="off" disabled={busy} />
      </AntForm.Item>
    </AntForm>
  )
}
