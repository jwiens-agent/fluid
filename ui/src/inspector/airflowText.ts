/** Airflow mode labels and hints (PLAN 67.5), shared by the single and the multi-edit Inspector. */
import type { AirflowMode } from '../model/schema'

export const AIRFLOW_MODE_LABEL: Record<AirflowMode, string> = {
  calculated: 'Calculated',
  user: 'User airflow',
  transfer: 'Transfer',
}

export const AIRFLOW_HINT = "At the room's supply-air temperature. Rooms in series must carry the same flow."
export const TRANSFER_HINT = 'Takes the airflow of its duct stream, set by the other rooms in it.'
