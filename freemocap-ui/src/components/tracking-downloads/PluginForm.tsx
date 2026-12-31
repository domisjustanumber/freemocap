// One screen of a plugin, drawn with the controls of FreeMoCap. A plugin ships no page of its own.
import SettingRow from '@/components/common/settings-layout/setting-row';
import SettingSelectInput from '@/components/common/settings-layout/setting-select-input';
import SettingToggleSwitch from '@/components/common/settings-layout/setting-toggle-switch';
import {electronIpc} from '@/services/electron-ipc/electron-ipc';
import type {PluginScreen} from '@/services/server/plugins';
import {fieldsOf, isRequired, kindOf, labelOf, optionsOf, type Draft, type FormField} from './plugin-form';

function Control({label, field, value, onChange}: {label: string; field: FormField; value: string | boolean; onChange: (value: string | boolean) => void}) {
    const kind = kindOf(field), text = String(value);
    if (kind === 'tick') return <SettingToggleSwitch label={label} isToggled={value === true} onToggle={onChange}/>;
    if (kind === 'pick') return <SettingSelectInput label={label} value={text} onChange={onChange}
        options={[...(text ? [] : [{label: 'Select…', value: ''}]), ...optionsOf(field).map((option, index) => ({label: option.label, value: String(index)}))]}/>;
    if ((kind === 'folder' || kind === 'file') && electronIpc) {
        const choose = async () => {
            const start = text ? {defaultPath: text} : undefined;
            const picked = await (kind === 'folder' ? electronIpc!.fileSystem.selectDirectory.mutate(start) : electronIpc!.fileSystem.selectFile.mutate(start));
            if (picked) onChange(picked);
        };
        return <button type="button" className="setting-path-button" aria-label={label} title={text || undefined} onClick={() => void choose()}>{text || <span className="setting-path-placeholder">{`Choose the ${kind}…`}</span>}</button>;
    }
    if (kind === 'names') return <textarea className="setting-text-input" aria-label={label} rows={4} placeholder="One name on each line" value={text}
        onChange={event => onChange(event.target.value)}/>;
    return <input className="setting-text-input" type={kind === 'hidden' ? 'password' : kind === 'number' ? 'number' : 'text'} aria-label={label} value={text}
        autoComplete="off" min={field.minimum} max={field.maximum} step={kind === 'number' ? field.multipleOf ?? 'any' : undefined}
        placeholder={kind === 'folder' || kind === 'file' ? `Path of the ${kind} on the server` : undefined} onChange={event => onChange(event.target.value)}/>;
}

export default function PluginForm({screen, draft, onChange}: {screen: PluginScreen; draft: Draft; onChange: (draft: Draft) => void}) {
    return <>
        {typeof screen.form.description === 'string' && <p className="settings-note">{screen.form.description}</p>}
        {fieldsOf(screen).map(([name, field]) => {
            const label = labelOf(name, field), error = screen.errors[name];
            const need = isRequired(screen, name) ? 'It needs an answer.' : 'You can leave it as it is.';
            return <div key={name}>
                <SettingRow label={label} info={{title: label, text: [field.description, need].filter(Boolean).join(' ')}}
                    control={<Control label={label} field={field} value={draft[name]} onChange={value => onChange({...draft, [name]: value})}/>}/>
                {error && <p className="settings-note settings-note-error" role="alert">{error}</p>}
            </div>;
        })}
        {Object.entries(screen.errors).filter(([name]) => !fieldsOf(screen).some(([field]) => field === name)).map(([name, error]) =>
            <p key={name} className="settings-note settings-note-error" role="alert">{error}</p>)}
    </>;
}
