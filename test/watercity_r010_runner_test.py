"""Cached runner and refill reauthorization before ANY ticket/native/supply."""
import ast,copy,sys,threading,unittest
from types import SimpleNamespace
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'controller'))
from campus_watercity_exclusion import assert_allowed
SOURCE=Path(__file__).resolve().parents[1]/'tools/watercity/run.py'
TREE=ast.parse(SOURCE.read_text())
class Reached(Exception):pass
class Runner(unittest.TestCase):
 def ns(self,name,extra):
  function=next(n for n in TREE.body if isinstance(n,ast.FunctionDef) and n.name==name)
  ns={'assert_allowed':assert_allowed,'LOCK':threading.Lock(),**extra}
  exec(compile(ast.Module(body=[function],type_ignores=[]),str(SOURCE),'exec'),ns);return ns
 def test_cached_row_rechecks_app_before_native_and_clears_ambiguous_budget(self):
  row={'id':30,'part':'E25_002','job':{'desired':{'blueprint':'unrelated'}}};calls=[];rows={'P01A':row};budget={'P01A':(0,row)}
  def denied(*a,**k):calls.append((a,k));raise ValueError('app authority denied')
  class Bridge:
   def inspect(self,_):raise Reached('native reached before reauthorization')
  ns=self.ns('service_slot',{'SITES':{'P01':(92,None,None,None,[[959,192,-9279]])},'api':denied,'BUDGET':budget,'checked':lambda r,s:r})
  with self.assertRaisesRegex(ValueError,'app authority denied'):ns['service_slot']('test','P01A',Bridge(),None,{},rows)
  self.assertEqual(len(calls),1);self.assertNotIn('P01A',rows);self.assertNotIn('P01A',budget)
 def test_retired_cached_row_is_denied_without_app_or_native(self):
  row={'id':999,'job':{'desired':{'blueprint':'EREBOR_E25_BAU_AP1040_M9200_X1088_Y64_Z-9152_R5'}}};rows={'P01A':row};budget={'P01A':(0,row)}
  def reached(*a,**k):raise Reached('forbidden route reached')
  ns=self.ns('service_slot',{'SITES':{'P01':(92,None,None,None,[[959,192,-9279]])},'api':reached,'BUDGET':budget,'checked':lambda r,s:r})
  class Bridge:
   def inspect(self,_):raise Reached('forbidden native reached')
  with self.assertRaisesRegex(ValueError,'excluded'):ns['service_slot']('test','P01A',Bridge(),None,{},rows)
  self.assertNotIn('P01A',rows);self.assertNotIn('P01A',budget)
 def test_ordinary_assignment_survives_nonidentity_adoption_annotation(self):
  row={'id':30,'part':'E25_002','job':{'desired':{'blueprint':'unrelated'}}};rows={'P01A':row}
  class Bridge:
   def inspect(self,_):raise Reached('reauthorized ordinary native read')
  ns=self.ns('service_slot',{'SITES':{'P01':(92,None,None,None,[[959,192,-9279]])},'api':lambda *a,**k:{**copy.deepcopy(row),'adopted':False},'BUDGET':{},'checked':lambda r,s:r})
  with self.assertRaisesRegex(Reached,'reauthorized'):ns['service_slot']('test','P01A',Bridge(),None,{},rows)
 def test_refill_never_renews_retired_cached_material_authority(self):
  row={'id':999,'job':{'desired':{'blueprint':'EREBOR_E25_BAU_AP1040_M9200_X1088_Y64_Z-9152_R5'}}};budget={'P01A':(100,row)};writes=[]
  class Stop:
   done=False
   def is_set(self):return self.done
   def wait(self,_):self.done=True
  def reached(*a,**k):raise Reached('retired row must not request new authority')
  ns=self.ns('refill',{'STOP':Stop(),'time':SimpleNamespace(time=lambda:100),'BUDGET':budget,'SUPPLY':{},'SITES':{'P01':(92,)},'read':lambda *a:{},'jsonwrite':lambda p,q:writes.append(q),'api':reached,'checked':lambda r,s:r})
  ns['refill']('test',{'P01':Path('.')})
  self.assertEqual(budget,{});self.assertEqual(writes[0]['targets'],{});self.assertEqual(writes[0]['craft'],{})
if __name__=='__main__':unittest.main()
