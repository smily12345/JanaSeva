const prisma = require('../config/db');
const routeCategory = async categoryId => {
  if (!categoryId) return null;
  return prisma.grievanceCategory.findFirst({ where: { id: categoryId, active: true }, include: { department: true } });
};
const slaDueAt = async (priority, departmentId, categoryId, submittedAt = new Date()) => {
  const rows = await prisma.sLAConfiguration.findMany({ where: { active: true, priority, OR: [{ departmentId, categoryId }, { departmentId, categoryId: null }, { departmentId: null, categoryId }, { departmentId: null, categoryId: null }] } });
  rows.sort((a,b) => (Number(Boolean(b.departmentId))+Number(Boolean(b.categoryId))) - (Number(Boolean(a.departmentId))+Number(Boolean(a.categoryId))));
  return rows.length ? new Date(submittedAt.getTime() + rows[0].hoursToResolve * 3600000) : null;
};
module.exports = { routeCategory, slaDueAt };
