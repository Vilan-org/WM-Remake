import { adminTitle } from '@/lib/staff'
import { HealthClient } from './health-client'

export const generateMetadata = adminTitle('Santé')

export default function HealthPage() {
  return <HealthClient />
}
