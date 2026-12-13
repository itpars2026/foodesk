import { useState } from 'react'
import type { FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'

import { api } from '@/api/client'
import type { ProfileOptions } from '@/api/types'
import { queryKeys } from '@/app/queryKeys'
import { getApiMessage } from '@/utils/errors'

import type {
  useProfileSubmissionGuard,
} from './useProfileSubmissionGuard'

type SubmissionGuard = ReturnType<typeof useProfileSubmissionGuard>

export function useEmployeeCreation(
  guard: SubmissionGuard,
  canCreateEmployee: boolean,
  options: ProfileOptions | null,
) {
  const queryClient = useQueryClient()
  const { scope, canUpdateUI, beginSubmission } = guard

  const [employeeFirstName, setEmployeeFirstName] = useState('')
  const [employeeLastName, setEmployeeLastName] = useState('')
  const [employeeNumber, setEmployeeNumber] = useState('')
  const [employeeNationalId, setEmployeeNationalId] = useState('')
  const [employeeBuilding, setEmployeeBuilding] = useState('')
  const [employeeDepartment, setEmployeeDepartment] = useState('')
  const [employeeBusy, setEmployeeBusy] = useState(false)
  const [employeeError, setEmployeeError] = useState('')
  const [employeeSuccess, setEmployeeSuccess] = useState('')

  async function createEmployee(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (employeeBusy || !canCreateEmployee || !options) return

    const personnelNumber = employeeNumber.trim()
    const nationalId = employeeNationalId.trim()
    const selectedBuilding = options.buildings.find(
      (option) => String(option.id) === employeeBuilding,
    )
    const selectedDepartment = options.departments.find(
      (option) => String(option.id) === employeeDepartment,
    )

    if (!personnelNumber || !selectedBuilding || !selectedDepartment) {
      setEmployeeSuccess('')
      setEmployeeError('کد پرسنلی، ساختمان و دپارتمان الزامی هستند.')
      return
    }

    if (!/^[0-9]{10}$/.test(nationalId)) {
      setEmployeeSuccess('')
      setEmployeeError('کد ملی باید دقیقاً ۱۰ رقم باشد.')
      return
    }

    const release = beginSubmission()
    if (!release) return

    setEmployeeBusy(true)
    setEmployeeError('')
    setEmployeeSuccess('')
    try {
      await scope.run(signal =>
        api('/employees', {
          method: 'POST',
          body: JSON.stringify({
            personnel_number: personnelNumber,
            national_id: nationalId,
            building_number: selectedBuilding.number,
            department_number: selectedDepartment.number,
            is_active: true,
            first_name: employeeFirstName.trim(),
            last_name: employeeLastName.trim(),
          }),
          signal,
        }),
      )

      if (!scope.isActive()) return

      await queryClient.cancelQueries({
        queryKey: queryKeys.groups.employees,
        exact: true,
      })

      if (!scope.isActive()) return

      await queryClient.invalidateQueries({
        queryKey: queryKeys.groups.employees,
        exact: true,
        refetchType: 'active',
      })

      if (!canUpdateUI()) return
      setEmployeeFirstName('')
      setEmployeeLastName('')
      setEmployeeNumber('')
      setEmployeeNationalId('')
      setEmployeeBuilding('')
      setEmployeeDepartment('')
      setEmployeeSuccess('کاربر جدید با موفقیت ایجاد شد. در اولین ورود باید رمز عبور خود را تغییر دهد.')
    } catch (error) {
      if (canUpdateUI()) {
        setEmployeeError(getApiMessage(error))
      }
    } finally {
      release()

      if (canUpdateUI()) {
        setEmployeeBusy(false)
      }
    }
  }


  return {
    employeeFirstName,
    employeeLastName,
    setEmployeeFirstName,
    setEmployeeLastName,
    employeeNumber,
    employeeNationalId,
    employeeBuilding,
    employeeDepartment,
    setEmployeeNumber,
    setEmployeeNationalId,
    setEmployeeBuilding,
    setEmployeeDepartment,
    employeeBusy,
    employeeError,
    employeeSuccess,
    setEmployeeError,
    setEmployeeSuccess,
    createEmployee,
  }
}
