import fs from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {compile,validate} from './core.mjs';
import {validateModel} from './workflow/contract.mjs';
import {renderText} from './text-projection.mjs';
export function exportModel(model,task,format='markdown'){
  const runtime=Object.hasOwn(model,'knowledge'),verdict=runtime?validateModel(model):validate(model);
  if(!verdict.ok)throw Error('Invalid semantic model: '+JSON.stringify(verdict.errors));
  return renderText(compile(runtime?model.knowledge:model,task),format);
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){
  try{
    const [file,task,format='markdown',...extra]=process.argv.slice(2);if(!file||!task||extra.length)throw Error('Usage: node semantic/export.mjs MODEL.json TASK_ID [text|markdown]');
    const data=JSON.parse(await fs.readFile(file,'utf8'));process.stdout.write(exportModel(data.model??data,task,format));
  }catch(error){process.stderr.write(error.message+'\n');process.exitCode=1;}
}
