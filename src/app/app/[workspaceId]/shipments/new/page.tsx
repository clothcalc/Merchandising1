import Link from 'next/link';
import type { Metadata } from 'next';
import { requireWorkspacePageAccess } from '@/lib/workspaces/page-context';
import { canWorkflowPage, statusLabel } from '@/lib/workflow/page-access';
import {
  listShipmentOrderOptions,
  SHIPMENT_MODES,
  SHIPMENT_TYPES
} from '@/lib/workflow/shipments';
import { AccessDenied } from '@/components/app/access-denied';
import { PageHeader } from '@/components/app/page-header';
import { ActionForm } from '@/components/forms/action-form';
import { FormSection, SelectField, TextAreaField, TextField } from '@/components/forms/fields';
import { SubmitButton } from '@/components/forms/submit-button';
import { quantity } from '@/components/workflow/phase6-ui';
import { createShipmentAction } from '@/app/actions/phase6';

export const metadata: Metadata = { title: 'New shipment' };

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}

export default async function NewShipmentPage({
  params,
  searchParams
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { workspaceId } = await params;
  const query = await searchParams;
  const { session, access } = await requireWorkspacePageAccess(workspaceId);
  if (!canWorkflowPage(access, 'shipment.create', 'module.shipment', 'write')) {
    return <AccessDenied workspaceId={workspaceId} />;
  }
  const base = '/app/' + workspaceId;
  const preselect = first(query.orderId);
  const orders = await listShipmentOrderOptions(session.userId, workspaceId);
  const selected = orders.find((order) => order.id === preselect) ?? null;

  return (
    <div className="space-y-7">
      <PageHeader
        overline="Logistics"
        title="Create a shipment"
        description="Create a draft shipment for a confirmed order. Allocate production orders on the shipment record, then request any over-shipment exception before booking."
        actions={
          <>
            <Link href={base + '/shipments'} className="gmms-button-secondary">All shipments</Link>
            <Link href={base + '/orders'} className="gmms-button-secondary">Orders</Link>
          </>
        }
      />

      {orders.length === 0 ? (
        <section className="gmms-card p-8 text-center sm:p-10">
          <h2 className="font-display text-xl font-semibold text-ink">No orders ready to ship</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            Confirm a buyer order and allocate at least one production order before creating a shipment.
          </p>
          <div className="mt-5 flex justify-center">
            <Link href={base + '/orders'} className="gmms-button">Orders</Link>
          </div>
        </section>
      ) : (
        <section className="gmms-card p-5 sm:p-6">
          <ActionForm action={createShipmentAction.bind(null, workspaceId)} className="space-y-7">
            <FormSection title="Order and shipment type" description="Select the order this shipment fulfils and how it is routed.">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <SelectField
                  name="orderId"
                  label="Order"
                  required
                  placeholder="Select an order"
                  defaultValue={preselect || undefined}
                  options={orders.map((order) => ({
                    value: order.id,
                    label:
                      order.orderNo + ' - ' + order.buyer.name + ' / ' + quantity(order.balanceQuantity) +
                      ' balance / ' + order.shipmentState.replace(/_/g, ' ').toLowerCase()
                  }))}
                />
                <SelectField
                  name="shipmentType"
                  label="Shipment type"
                  defaultValue="PARTIAL"
                  options={SHIPMENT_TYPES.map((type) => ({
                    value: type,
                    label: type === 'FULL' ? 'Full shipment' : statusLabel(type)
                  }))}
                />
                <SelectField
                  name="mode"
                  label="Mode"
                  defaultValue="SEA"
                  options={SHIPMENT_MODES.map((mode) => ({ value: mode, label: statusLabel(mode) }))}
                />
              </div>
              {selected ? (
                <div className="rounded-md border border-line bg-surface2/60 px-4 py-3 text-xs text-muted">
                  <p className="font-semibold text-ink">
                    {selected.orderNo} - {selected.buyer.name}
                  </p>
                  <p className="mt-1">
                    Ordered {quantity(selected.quantityNumber)} / shipped {quantity(selected.shippedQuantity)} / balance{' '}
                    {quantity(selected.balanceQuantity)}
                  </p>
                  <ul className="mt-2 space-y-1">
                    {selected.productionOrders.map((production) => (
                      <li key={production.id}>
                        {production.productionOrderNo} ({production.factory.name}): ordered {quantity(production.orderedQuantity)}, shipped{' '}
                        {quantity(production.shippedQuantity)}, remaining {quantity(production.remainingQuantity)}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </FormSection>

            <FormSection title="Logistics and dates" description="Carrier, routing and milestone dates. Every field can be updated later while the shipment is draft.">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <TextField name="forwarderName" label="Forwarder" maxLength={200} />
                <TextField name="carrierName" label="Carrier" maxLength={200} />
                <TextField name="vesselName" label="Vessel / flight" maxLength={200} />
                <TextField name="voyageNo" label="Voyage / flight no" maxLength={80} />
                <TextField name="containerNo" label="Container no" maxLength={80} />
                <TextField name="sealNo" label="Seal no" maxLength={80} />
                <TextField name="blNo" label="Bill of lading no" maxLength={80} />
                <TextField name="blDate" label="BL date" type="date" />
                <TextField name="portOfLoading" label="Port of loading" maxLength={120} />
                <TextField name="portOfDischarge" label="Port of discharge" maxLength={120} />
                <TextField name="destinationCountry" label="Destination country" maxLength={120} />
                <TextField name="incoterms" label="Incoterms" placeholder="FOB" maxLength={80} />
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
                <TextField name="exFactoryDate" label="Ex-factory date" type="date" />
                <TextField name="cargoHandoverDate" label="Cargo handover" type="date" />
                <TextField name="etd" label="ETD" type="date" />
                <TextField name="eta" label="ETA" type="date" />
                <TextField name="actualShipmentDate" label="Actual shipment" type="date" />
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <TextField name="cartons" label="Total cartons" type="number" min="0" step="1" hint="Leave blank to sum allocation cartons" />
                <TextField name="grossWeightKg" label="Gross weight (kg)" type="number" min="0" step="0.0001" />
                <TextField name="netWeightKg" label="Net weight (kg)" type="number" min="0" step="0.0001" />
                <TextField name="cbm" label="CBM" type="number" min="0" step="0.0001" />
              </div>
              <TextAreaField name="notes" label="Notes" rows={3} />
            </FormSection>

            <SubmitButton>Create draft shipment</SubmitButton>
          </ActionForm>
        </section>
      )}
    </div>
  );
}
