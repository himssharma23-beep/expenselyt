(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.tenantInvoiceSummary = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function amount(value) {
    return String(Math.round((Number(value) || 0) * 100) / 100);
  }

  function build(invoices, month) {
    const rows = (Array.isArray(invoices) ? invoices : [])
      .filter(row => String(row.invoice_month || '') === month)
      .slice().sort((a, b) => String(a.tenant_name_snapshot || '').localeCompare(String(b.tenant_name_snapshot || '')));
    const tenants = rows.map(row => {
      const name = String(row.tenant_name_snapshot || 'Tenant').trim();
      const lines = [name, `Rent - ${amount(row.rent_amount_snapshot)}`, `Garbage - ${amount(row.cleaning_charge_snapshot)}`, `Water - ${amount(row.water_charge_snapshot)}`];
      if (Number(row.sewerage_charge_snapshot)) lines.push(`Sewerage - ${amount(row.sewerage_charge_snapshot)}`);
      const extras = Array.isArray(row.other_charge_items) ? row.other_charge_items : [];
      extras.forEach(item => lines.push(`${String(item.detail || 'Other charges').trim()} - ${amount(item.amount)}`));
      const itemSum = extras.reduce((sum, item) => sum + (Number(item.amount) || 0), 0);
      const remainder = Math.round(((Number(row.other_charges_snapshot) || 0) - itemSum) * 100) / 100;
      if (remainder) lines.push(`Other charges - ${amount(remainder)}`);
      const extra = Number(row.extra_electricity_units) || 0;
      const adjustment = extra ? ` (${extra > 0 ? '+' : ''}${amount(extra)})` : '';
      lines.push(`Electricity - ${amount(row.current_electricity_units)} - ${amount(row.previous_electricity_units)}${adjustment} = ${amount(row.electricity_units_used)} => ${amount(row.electricity_amount)}`);
      lines.push(`Total - ${amount(row.total_amount)}`);
      return { id: row.id, name, total: Number(row.total_amount) || 0, text: lines.join('\n') };
    });
    const total = Math.round(tenants.reduce((sum, tenant) => sum + tenant.total, 0) * 100) / 100;
    const totalsText = tenants.length ? `${tenants.map(tenant => `${tenant.name} - ${amount(tenant.total)}`).join(', ')}\nTotal - ${amount(total)}` : '';
    return { tenants, total, totalsText, text: [...tenants.map(tenant => tenant.text), totalsText].filter(Boolean).join('\n\n') };
  }
  function balance(invoice) {
    const total = Math.round(Number(invoice.total_amount || 0)*100);
    const paid = invoice.payment_status === 'paid' ? total : Math.min(total,Math.max(0,Math.round(Number(invoice.paid_amount || 0)*100)));
    return {total:total/100,paid:paid/100,due:(total-paid)/100,settled:paid>=total};
  }

  function stats(invoices) {
    const values = invoices.map(balance);
    const sum = key => Math.round(values.reduce((n,v)=>n+v[key],0)*100)/100;
    const total=sum('total'), paid=sum('paid');
    return {total,paid,due:sum('due'),count:values.length,paidCount:values.filter(v=>v.settled).length,
      percent:total>0?Math.min(100,paid/total*100):values.length?100:0};
  }

  function generationMonth(month, tenants, invoices) {
    if(!tenants.length || !tenants.every(t=>invoices.some(i=>String(i.tenant_id)===String(t.id) && i.invoice_month===month))) return month;
    const [y,m]=month.split('-').map(Number);
    return (m===12?y+1:y)+'-'+String(m%12+1).padStart(2,'0');
  }

  function draft(invoice, tenant, building, monthLabel, kind, money) {
    const {total,paid,due,settled}=balance(invoice);
    const name=invoice.tenant_name_snapshot || tenant?.tenant_name || 'Tenant';
    const room=invoice.room_label_snapshot;
    const intro=`Hi ${name},\n${[building,room,monthLabel].filter(Boolean).join(' · ')}`;
    const phone=String(tenant?.contact_number||'').trim();
    const digits=phone.replace(/\D/g,'');
    const number=/^\+?[\d() -]+$/.test(phone) && /^[1-9]\d{9,14}$/.test(digits)
      ? (digits.length===10 && !phone.startsWith('+')?'91':'')+digits : '';
    const remaining=settled?'Paid in full.':`Balance due: ${money(due)}`;
    const dueDate=!settled && invoice.due_date?'\nDue date: '+String(invoice.due_date).slice(0,10):'';
    let body;
    if(kind==='Receipt') body=`Payment received: ${money(paid)}\n${remaining}\nThank you!`;
    else if(kind==='Reminder') body=`A friendly rent payment reminder.\n${remaining}${dueDate}`;
    else {
      const lines=build([invoice],invoice.invoice_month).tenants[0].text.split('\n').slice(1,-1);
      body=[...lines,'Total: '+money(total),'Received: '+money(paid),remaining+dueDate].join('\n');
    }
    const text=intro+'\n\n'+body;
    const query='text='+encodeURIComponent(text);
    return {name,number,text,web:`https://wa.me/${number}?${query}`,app:'whatsapp://send?'+(number?'phone='+number+'&':'')+query};
  }

  function status(invoice) {
    const b=balance(invoice);
    return b.settled?'Paid':b.paid>0?'Partial':'Pending';
  }

  function breakdown(invoices) {
    const totals=new Map();
    for(const row of invoices){
      const key=String(row.tenant_id);
      const group=totals.get(key)||{key,name:row.tenant_name_snapshot||'Tenant',rent:0,power:0,units:0,total:0};
      group.rent+=Number(row.rent_amount_snapshot||0);
      group.power+=Number(row.electricity_amount||0);
      group.units+=Number(row.electricity_units_used||0);
      group.total+=Number(row.total_amount||0);
      totals.set(key,group);
    }
    return Array.from(totals.values(),g=>({...g,other:Math.round((g.total-g.rent-g.power)*100)/100,units:Math.round(g.units*100)/100}))
      .sort((a,b)=>b.units-a.units);
  }
  return { build, balance, stats, generationMonth, draft, status, breakdown };
});
