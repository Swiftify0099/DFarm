import React, { useState, useEffect, useCallback } from 'react'
import type { CustomerIdentity } from '@/types'
import { customersApi, getStoredOperatorAuth } from '@/api/client'
import { localDB } from '@/services/local-storage'
import { ClayModal, ClayInput, ClayButton, ClayBadge } from '@/components/ui'
import { Search, UserCheck, MapPin, Phone, UserPlus } from 'lucide-react'
import { RegisterProvisionalCustomerModal } from './RegisterProvisionalCustomerModal'

interface CustomerLookupModalProps {
  isOpen: boolean
  onClose: () => void
  onSelectCustomer: (customer: CustomerIdentity) => void
}

export const CustomerLookupModal: React.FC<CustomerLookupModalProps> = ({
  isOpen,
  onClose,
  onSelectCustomer,
}) => {
  const [searchTerm, setSearchTerm] = useState('')
  const [customers, setCustomers] = useState<CustomerIdentity[]>([])
  const [isLoading, setIsLoading] = useState(false)
  const [showRegisterModal, setShowRegisterModal] = useState(false)

  const loadCustomers = useCallback(async (search?: string) => {
    setIsLoading(true)
    const { dairyId, centerId } = getStoredOperatorAuth()
    let offlineMatches: CustomerIdentity[] = []
    if (dairyId) {
      try {
        offlineMatches = await localDB.searchCustomersOffline({
          dairyId,
          centerId,
          query: search,
        })
      } catch {
        offlineMatches = []
      }
    }

    if (offlineMatches.length > 0 || !navigator.onLine) {
      setCustomers(offlineMatches)
    }

    if (navigator.onLine) {
      try {
        const onlineData = await customersApi.list(search ? { search } : { limit: 100 })
        const byId = new Map<string, CustomerIdentity>()
        // Keep pending provisional customers alongside freshly fetched directory results
        for (const c of offlineMatches.filter((x) => x.isProvisional)) {
          byId.set(c.id, c)
        }
        for (const c of onlineData) {
          byId.set(c.id, c)
        }
        if (byId.size > 0 || offlineMatches.length === 0) {
          setCustomers(Array.from(byId.values()))
        }
      } catch {
        setCustomers(offlineMatches)
      }
    }
    setIsLoading(false)
  }, [])

  useEffect(() => {
    if (isOpen) {
      loadCustomers(searchTerm)
    }
  }, [isOpen, loadCustomers])

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault()
    loadCustomers(searchTerm)
  }

  const handleSelect = (customer: CustomerIdentity) => {
    onSelectCustomer(customer)
    onClose()
  }

  return (
    <>
      <ClayModal
        isOpen={isOpen}
        onClose={onClose}
        title="Manual Patron Search & Directory"
        description="Searches offline cached directory, provisional registrations, and server records by code, name, mobile, or RFID."
        size="lg"
      >
        <div className="space-y-4">
          <form onSubmit={handleSearch} className="flex gap-2">
            <ClayInput
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value)
                loadCustomers(e.target.value)
              }}
              placeholder="Search patron (e.g. Patil, F-001, 9822..., RFID UID)"
              leftIcon={<Search className="w-4 h-4 text-text-muted" />}
              className="flex-1"
              autoFocus
            />
            <ClayButton type="submit" variant="primary">
              Search
            </ClayButton>
            <ClayButton
              type="button"
              variant="outline"
              onClick={() => setShowRegisterModal(true)}
            >
              <UserPlus className="w-4 h-4 mr-1 text-primary-orange" />
              New Customer
            </ClayButton>
          </form>

          <div className="max-h-80 overflow-y-auto space-y-2 pr-1">
            {isLoading && customers.length === 0 ? (
              <div className="py-8 text-center text-text-muted text-xs">
                Searching dairy directory...
              </div>
            ) : customers.length === 0 ? (
              <div className="py-8 text-center space-y-2">
                <p className="text-text-muted text-xs">
                  No matching patron records found in offline cache{navigator.onLine ? ' or server' : ''}.
                </p>
                <ClayButton
                  type="button"
                  variant="primary"
                  size="sm"
                  onClick={() => setShowRegisterModal(true)}
                >
                  <UserPlus className="w-3.5 h-3.5 mr-1" />
                  REGISTER NEW CUSTOMER
                </ClayButton>
              </div>
            ) : (
              customers.map((cust) => (
                <div
                  key={cust.id}
                  onClick={() => handleSelect(cust)}
                  className="p-3 bg-cream rounded-xl border border-border-subtle hover:border-primary-orange hover:bg-peach/30 transition-all flex items-center justify-between cursor-pointer group"
                >
                  <div className="flex items-center space-x-3">
                    <div className="w-9 h-9 rounded-lg bg-peach flex items-center justify-center font-bold text-primary-orange group-hover:bg-primary-orange group-hover:text-white transition-colors">
                      {cust.customerCode || cust.farmerCode}
                    </div>
                    <div>
                      <div className="flex items-center space-x-2">
                        <h4 className="text-sm font-bold text-text-primary group-hover:text-primary-orange">
                          {cust.fullName}
                        </h4>
                        {cust.isProvisional && (
                          <ClayBadge variant="warning" size="sm">
                            PENDING_SERVER_RECONCILIATION
                          </ClayBadge>
                        )}
                      </div>
                      <div className="flex items-center space-x-3 text-xs text-text-muted mt-0.5">
                        <span className="flex items-center space-x-1">
                          <MapPin className="w-3 h-3 text-text-muted" />
                          <span>{cust.village || 'Local Center'}</span>
                        </span>
                        <span className="flex items-center space-x-1">
                          <Phone className="w-3 h-3 text-text-muted" />
                          <span>{cust.mobileNumber || 'Unlisted'}</span>
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center space-x-3">
                    <ClayBadge variant="primary" size="sm">
                      {cust.preferredCategory}
                    </ClayBadge>
                    <ClayButton variant="secondary" size="sm" onClick={() => handleSelect(cust)}>
                      <UserCheck className="w-3.5 h-3.5 mr-1 text-primary-orange" />
                      Select
                    </ClayButton>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </ClayModal>

      <RegisterProvisionalCustomerModal
        isOpen={showRegisterModal}
        onClose={() => setShowRegisterModal(false)}
        onRegistered={(created) => {
          onSelectCustomer(created)
          onClose()
        }}
      />
    </>
  )
}
