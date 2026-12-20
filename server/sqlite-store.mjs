import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

// The same SQL and atomic batches run on D1 and on the standalone Node server.
export function openDatabase(filename=':memory:'){
  if(filename!==':memory:')fs.mkdirSync(path.dirname(path.resolve(filename)),{recursive:true});
  const database=new DatabaseSync(filename);
  try{
    database.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;');
    if(filename!==':memory:')database.exec('PRAGMA journal_mode=WAL;');
    database.exec('CREATE TABLE IF NOT EXISTS local_migrations (name TEXT PRIMARY KEY)');
    const folder=new URL('../drizzle/',import.meta.url);
    for(const name of fs.readdirSync(folder).filter(name=>name.endsWith('.sql')).sort()){
      if(database.prepare('SELECT name FROM local_migrations WHERE name=?').get(name))continue;
      database.exec('BEGIN IMMEDIATE');
      try{database.exec(fs.readFileSync(new URL(name,folder),'utf8'));database.prepare('INSERT INTO local_migrations(name) VALUES (?)').run(name);database.exec('COMMIT');}
      catch(error){database.exec('ROLLBACK');throw error;}
    }
  }catch(error){database.close();throw error;}
  class Statement{
    constructor(sql,args=[]){this.sql=sql;this.args=args;}
    bind(...args){return new Statement(this.sql,args);}
    async first(column){const row=database.prepare(this.sql).get(...this.args);return row?(column?row[column]:{...row}):null;}
    async all(){return{success:true,results:database.prepare(this.sql).all(...this.args).map(row=>({...row}))};}
    execute(){
      const statement=database.prepare(this.sql);
      if(statement.columns().length)return{success:true,results:statement.all(...this.args).map(row=>({...row})),meta:{changes:0}};
      const result=statement.run(...this.args);return{success:true,results:[],meta:{changes:Number(result.changes)}};
    }
    async run(){return this.execute();}
  }
  return{
    prepare(sql){return new Statement(sql);},
    async batch(statements){database.exec('BEGIN IMMEDIATE');try{const results=statements.map(statement=>statement.execute());database.exec('COMMIT');return results;}catch(error){database.exec('ROLLBACK');throw error;}},
    close(){database.close();},raw:database,
  };
}
