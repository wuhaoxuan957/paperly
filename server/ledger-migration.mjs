import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { openDatabase } from './sqlite-store.mjs';

export const LEDGER_TABLES={
  billing_accounts:['id','recovery_hash','balance','created_at','wallet_fen','username','password_hash'],
  billing_admins:['id','site_user_id','created_at'],
  billing_auth_limits:['key','window_start','attempts'],
  billing_exports:['account_id','content_hash','debited','created_at'],
  billing_orders:['id','account_id','plan_id','fen','credits','status','claimed_transaction','verified_transaction','submitted_at','reviewed_by','review_reason','created_at','updated_at','kind'],
  billing_purchases:['account_id','request_id','plan_id','fen','credits','completed','created_at'],
  billing_sessions:['hash','account_id','expires_at'],
};
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const json=value=>JSON.stringify(canonical(value));
export const ledgerHash=tables=>createHash('sha256').update(json(tables)).digest('hex');
const integer=(value,label)=>{if(!Number.isSafeInteger(value)||value<0)throw new Error(`Invalid non-negative integer: ${label}`);};

export function validateTables(tables){
  if(!tables||Object.keys(tables).sort().join('|')!==Object.keys(LEDGER_TABLES).sort().join('|'))throw new Error('The snapshot must contain exactly the seven expected ledger tables.');
  for(const [table,columns]of Object.entries(LEDGER_TABLES)){
    const rows=tables[table];if(!Array.isArray(rows)||rows.length>100000)throw new Error(`Invalid table size: ${table}`);
    for(const row of rows){
      if(!row||typeof row!=='object'||Object.keys(row).sort().join('|')!==[...columns].sort().join('|'))throw new Error(`Unexpected or missing columns: ${table}`);
      if(Object.values(row).some(value=>value!==null&&!['string','number'].includes(typeof value)))throw new Error(`Invalid cell: ${table}`);
      if(Object.values(row).some(value=>typeof value==='number'&&!Number.isSafeInteger(value)))throw new Error(`Invalid numeric cell: ${table}`);
    }
  }
  for(const account of tables.billing_accounts){
    integer(account.wallet_fen,'wallet_fen');integer(account.balance,'balance');
    if(!/^[a-f0-9]{64}$/.test(account.recovery_hash))throw new Error('Incomplete recovery hash; refusing a truncated export.');
    if(account.username!==null&&!/^pbkdf2-sha256\$100000\$[a-f0-9]{32}\$[a-f0-9]{64}$/.test(account.password_hash||''))throw new Error('Incomplete password hash; refusing a truncated export.');
  }
  for(const order of tables.billing_orders){integer(order.fen,'order.fen');integer(order.credits,'order.credits');if(!['pending','review','approved','rejected'].includes(order.status)||!['package','recharge'].includes(order.kind))throw new Error('Unknown order state or kind.');}
  for(const purchase of tables.billing_purchases){integer(purchase.fen,'purchase.fen');integer(purchase.credits,'purchase.credits');if(![0,1].includes(purchase.completed))throw new Error('Invalid purchase state.');}
  for(const item of tables.billing_exports)if(!/^[a-f0-9]{64}$/.test(item.content_hash)||![0,1].includes(item.debited))throw new Error('Invalid export entitlement.');
  for(const item of tables.billing_sessions)if(!/^[a-f0-9]{64}$/.test(item.hash))throw new Error('Incomplete session hash.');
  return tables;
}

export function ledgerSummary(tables){
  return{counts:Object.fromEntries(Object.entries(tables).map(([table,rows])=>[table,rows.length])),registeredAccounts:tables.billing_accounts.filter(row=>row.username!==null).length,walletFen:tables.billing_accounts.reduce((sum,row)=>sum+row.wallet_fen,0),exportCredits:tables.billing_accounts.reduce((sum,row)=>sum+row.balance,0),approvedOrderFen:tables.billing_orders.filter(row=>row.status==='approved').reduce((sum,row)=>sum+row.fen,0),completedPurchaseFen:tables.billing_purchases.filter(row=>row.completed===1).reduce((sum,row)=>sum+row.fen,0)};
}

export function makeSnapshot(tables,{projectId,sourceCommit,frozen=false,readStartedAt,readCompletedAt}={}){
  validateTables(tables);
  const ordered=Object.fromEntries(Object.entries(LEDGER_TABLES).map(([table,columns])=>[table,tables[table].map(row=>Object.fromEntries(columns.map(column=>[column,row[column]]))).sort((a,b)=>json(a).localeCompare(json(b),'en'))]));
  return{format:'paperly-ledger-v1',createdAt:new Date().toISOString(),source:{projectId,sourceCommit,frozen,readStartedAt,readCompletedAt},contentSha256:ledgerHash(ordered),summary:ledgerSummary(ordered),tables:ordered};
}

export function verifySnapshot(snapshot){
  if(snapshot?.format!=='paperly-ledger-v1')throw new Error('Unsupported snapshot format.');
  validateTables(snapshot.tables);
  if(ledgerHash(snapshot.tables)!==snapshot.contentSha256)throw new Error('Snapshot checksum mismatch.');
  if(json(ledgerSummary(snapshot.tables))!==json(snapshot.summary))throw new Error('Snapshot account or monetary totals mismatch.');
  return snapshot;
}

export function importLedger(snapshot,destination,{allowLiveCopy=false}={}){
  verifySnapshot(snapshot);
  if(snapshot.source.frozen!==true&&!allowLiveCopy)throw new Error('This is a live rehearsal copy. Freeze source writes and export again before production cutover.');
  destination=path.resolve(destination);
  if(fs.existsSync(destination))throw new Error('Destination already exists; no existing ledger will be overwritten.');
  fs.mkdirSync(path.dirname(destination),{recursive:true});
  const temporary=destination+'.import-'+crypto.randomUUID();const DB=openDatabase(temporary);
  try{
    DB.raw.exec('BEGIN IMMEDIATE');
    try{
      for(const [table,columns]of Object.entries(LEDGER_TABLES)){
        const statement=DB.raw.prepare(`INSERT INTO ${table} (${columns.join(',')}) VALUES (${columns.map(()=>'?').join(',')})`);
        for(const row of snapshot.tables[table])statement.run(...columns.map(column=>row[column]));
      }
      if(DB.raw.prepare('PRAGMA foreign_key_check').all().length)throw new Error('Imported data contains broken account references.');
      DB.raw.exec('COMMIT');
    }catch(error){DB.raw.exec('ROLLBACK');throw error;}
    const actual=Object.fromEntries(Object.keys(LEDGER_TABLES).map(table=>[table,DB.raw.prepare(`SELECT * FROM ${table}`).all().map(row=>({...row}))]));
    const verified=makeSnapshot(actual,snapshot.source);
    if(verified.contentSha256!==snapshot.contentSha256)throw new Error('Imported rows differ from the source snapshot.');
    DB.raw.exec('PRAGMA wal_checkpoint(TRUNCATE)');
    DB.close();
    fs.copyFileSync(temporary,destination,fs.constants.COPYFILE_EXCL);fs.unlinkSync(temporary);
    return{...snapshot.summary,contentSha256:snapshot.contentSha256,databaseFile:destination,rehearsal:snapshot.source.frozen!==true};
  }catch(error){try{DB.close();}catch{}throw error;}
  finally{for(const suffix of ['','-wal','-shm'])if(fs.existsSync(temporary+suffix))fs.unlinkSync(temporary+suffix);}
}
