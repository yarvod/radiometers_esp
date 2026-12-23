export type HistoryChartKey =
  | 'temp'
  | 'adc'
  | 'brightness'
  | 'loadCheck'
  | 'teff'
  | 'tau'
  | 'pwv'
  | 'meteo'
  | 'correctionSkyError'
  | 'correctionLoadError'
  | 'correctionTk2'
  | 'correctionTk3'
  | 'correctionPwv2'
  | 'correctionPwv3'

export type HistoryChartDefinition = {
  key: HistoryChartKey
  title: string
  labels: string[]
  datetimes: string[]
  datasets: Array<Record<string, any>>
  atmosphere?: boolean
}
