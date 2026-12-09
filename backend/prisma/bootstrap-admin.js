require('dotenv').config();
const bcrypt=require('bcryptjs');
const prisma=require('../src/config/db');
async function main(){
 const email=process.env.BOOTSTRAP_ADMIN_EMAIL?.toLowerCase();
 const password=process.env.BOOTSTRAP_ADMIN_PASSWORD;
 const fullName=process.env.BOOTSTRAP_ADMIN_NAME;
 if(!email||!password||password.length<10||!fullName)throw new Error('Set BOOTSTRAP_ADMIN_EMAIL, BOOTSTRAP_ADMIN_PASSWORD (10+ characters), and BOOTSTRAP_ADMIN_NAME');
 if(await prisma.user.count({where:{role:'ADMINISTRATOR',deletedAt:null}}))throw new Error('An administrator already exists; use the authenticated user provisioning API');
 const user=await prisma.user.create({data:{email,passwordHash:await bcrypt.hash(password,12),fullName,role:'ADMINISTRATOR'}});
 console.log(`Created initial administrator: ${user.email}`);
}
main().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>prisma.$disconnect());
