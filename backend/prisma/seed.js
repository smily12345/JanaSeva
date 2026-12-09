require('dotenv').config();
const prisma=require('../src/config/db');
async function main(){
 const departments=[['Public Works','PWD'],['Water and Sanitation','WATER'],['Electricity','POWER'],['Health Services','HEALTH'],['Municipal Services','MUNICIPAL']];
 const ids={};for(const [name,code] of departments){const d=await prisma.department.upsert({where:{code},update:{name,active:true},create:{name,code}});ids[code]=d.id;}
 const categories=[['Roads and Streetlights','PWD'],['Water Supply','WATER'],['Electricity Outage','POWER'],['Public Health','HEALTH'],['Waste Management','MUNICIPAL']];
 for(const [name,code] of categories)await prisma.grievanceCategory.upsert({where:{name},update:{departmentId:ids[code],active:true},create:{name,departmentId:ids[code]}});
 for(const [priority,hours] of [['LOW',240],['MEDIUM',120],['HIGH',48],['CRITICAL',24]])await prisma.sLAConfiguration.upsert({where:{id:`seed-${priority.toLowerCase()}`},update:{hoursToResolve:hours,active:true},create:{id:`seed-${priority.toLowerCase()}`,priority,hoursToResolve:hours}});
 console.log('Seeded departments, categories, and default SLA targets. No accounts or grievance records were fabricated.');
}
main().catch(e=>{console.error(e);process.exitCode=1}).finally(()=>prisma.$disconnect());
