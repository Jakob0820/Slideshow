import { useId, type JSX } from 'react'
import Info from './Info'

export default function Slider(props: {
  label: string
  info?: string
  value: number
  display: string
  min: number
  max: number
  step: number
  disabled?: boolean
  onChange(value: number): void
}): JSX.Element {
  const { label, info, display, onChange, ...range } = props
  const id = useId()
  return (
    <div className={props.disabled ? 'slider is-off' : 'slider'}>
      <span className="with-info">
        <label htmlFor={id}>{label}</label>
        {info && <Info>{info}</Info>}
      </span>
      <output htmlFor={id}>{display}</output>
      <input
        id={id}
        type="range"
        aria-valuetext={display}
        {...range}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  )
}
